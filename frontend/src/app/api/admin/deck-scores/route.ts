import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { adminGate } from "@/lib/adminGuard";
import { badRequest } from "@/lib/apiErrors";
import { isAutoGraded } from "@/lib/scoring";

export const dynamic = "force-dynamic";

// Current grades for the runs a video slideshow shows, read when the deck loads.
//
// GET /api/admin/deck-scores?runs=<id>,<id>,...
//
// The decks in [local path]<video>\slideshow are single HTML files
// opened from disk (origin "null"). They used to bake every grade in at build
// time, so a grade changed in the Arena while recording left the ranking slides
// stale. Now each deck lists its run IDs and asks for their scores at load
// time; its ranking slides recompute from the answer. Local only (adminGate);
// CORS is open because a file:// page has no origin to name, and the route
// returns grades the public site publishes anyway.

const ID = /^[a-z0-9]{20,40}$/i;
const CORS = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" };

export async function GET(req: NextRequest) {
  const denied = adminGate();
  if (denied) return denied;

  const ids = (req.nextUrl.searchParams.get("runs") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (ids.length === 0 || ids.length > 2000 || !ids.every((id) => ID.test(id))) {
    return badRequest("runs must be 1 to 2000 comma-separated run IDs");
  }

  // Chunked: SQLite caps bound parameters per statement (the /publish P2029 bug).
  const rows: { id: string; model: string; finalScore: number | null; scoreLabel: string | null; scoreNotes: string | null }[] = [];
  for (let i = 0; i < ids.length; i += 500) {
    rows.push(
      ...(await prisma.run.findMany({
        where: { id: { in: ids.slice(i, i + 500) } },
        select: { id: true, model: true, finalScore: true, scoreLabel: true, scoreNotes: true },
      }))
    );
  }

  const scores: Record<string, { model: string; score: number | null; label: string | null; auto: boolean }> = {};
  for (const r of rows) {
    scores[r.id] = { model: r.model, score: r.finalScore, label: r.scoreLabel, auto: isAutoGraded(r.scoreNotes) };
  }
  return NextResponse.json({ at: new Date().toISOString(), scores }, { headers: CORS });
}
