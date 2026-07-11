import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { adminGate } from "@/lib/adminGuard";
import { readJson, badRequest, isRecordNotFound } from "@/lib/apiErrors";

// POST /api/headtohead — record one pairwise vote between two runs.
// Body: { challengeId, runAId, runBId, winner: "A" | "B" | "tie" }
// Standings are never stored; the head-to-head page replays votes (see
// src/lib/elo.ts), so a vote row is the only state this endpoint writes.
export async function POST(req: NextRequest) {
  const denied = adminGate();
  if (denied) return denied;

  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");

  const { challengeId, runAId, runBId, winner } = body as {
    challengeId?: string;
    runAId?: string;
    runBId?: string;
    winner?: string;
  };

  if (!challengeId || !runAId || !runBId) {
    return badRequest("challengeId, runAId and runBId are required");
  }
  if (runAId === runBId) {
    return badRequest("runAId and runBId must be different runs");
  }
  if (winner !== "A" && winner !== "B" && winner !== "tie") {
    return badRequest('winner must be "A", "B" or "tie"');
  }

  const runs = await prisma.run.findMany({
    where: { id: { in: [runAId, runBId] } },
    select: { id: true, challengeId: true, status: true },
  });
  if (runs.length !== 2) {
    return NextResponse.json({ error: "One or both runs not found" }, { status: 404 });
  }
  for (const r of runs) {
    if (r.challengeId !== challengeId) {
      return badRequest("Both runs must belong to the given challenge");
    }
    if (r.status !== "completed") {
      return badRequest("Only completed runs can be voted on");
    }
  }

  const vote = await prisma.headToHeadVote.create({
    data: { challengeId, runAId, runBId, winner },
  });

  return NextResponse.json(vote, { status: 201 });
}

// DELETE /api/headtohead — undo a vote (e.g. a misclick mid-stream).
// Body: { voteId }
export async function DELETE(req: NextRequest) {
  const denied = adminGate();
  if (denied) return denied;

  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");
  const { voteId } = body as { voteId?: string };
  if (!voteId) return badRequest("voteId is required");

  try {
    await prisma.headToHeadVote.delete({ where: { id: voteId } });
  } catch (err) {
    if (isRecordNotFound(err)) {
      return NextResponse.json({ error: "Vote not found" }, { status: 404 });
    }
    throw err;
  }
  return NextResponse.json({ ok: true });
}
