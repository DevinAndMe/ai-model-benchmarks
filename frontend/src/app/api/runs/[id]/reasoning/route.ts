import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { adminGate } from "@/lib/adminGuard";
import { parseRawResponse, reasoningFromRaw } from "@/lib/openrouter";

type Params = { params: Promise<{ id: string }> };

// GET /api/runs/:id/reasoning — the model's thinking for a run, on demand.
//
// Reasoning text is big (one nemotron run in three-bugs-and-a-lie stored 117,616
// characters; a 24-column arena round came to 664KB between them) and it is only
// ever looked at deliberately. So the arena ships each column a CHARACTER COUNT
// and fetches the text from here when you actually open it — which is what lets
// every answered column offer its thinking without putting all of it into the
// page payload.
//
// It lives in Turn.rawResponse rather than a column of its own: Turn has no
// field for it, and the completion payload is the only record. See
// ARENA_FEATURE_DOCUMENTATION.md § "What restore costs".
export async function GET(_req: NextRequest, { params }: Params) {
  // Same gate as the arena itself, which is the only thing that calls this. A
  // run's thinking is not part of the public read-only site.
  const denied = adminGate();
  if (denied) return denied;

  const { id } = await params;

  // Turn 1 only, matching what the arena restores. A multi-turn run's later
  // turns are not part of a fan-out column.
  const turn = await prisma.turn.findFirst({
    where: { runId: id, turnNumber: 1 },
    select: { rawResponse: true },
  });

  if (!turn) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

  const reasoning = reasoningFromRaw(parseRawResponse(turn.rawResponse));
  return NextResponse.json({ reasoning, chars: reasoning.length });
}
