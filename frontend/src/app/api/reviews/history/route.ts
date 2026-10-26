import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { adminGate } from "@/lib/adminGuard";
import { badRequest } from "@/lib/apiErrors";
import { MAX_REVIEW_ENTRANTS, findComparableRuns, inputKeyOf } from "@/lib/reviewHistory";
import {
  FOCUS_SIZE,
  catalogFacts,
  classifyCandidates,
  suggestFocus,
  type FocusCandidate,
} from "@/lib/reviewFocus";

// GET /api/reviews/history?arenaSessionId=… — what a cross-round review could
// reach, before you pay for one.
//
// Returns *every* comparable earlier answer with no date filter applied, and the
// panel does the windowing client-side. That is the whole point of the shape:
// the host slides "last 30 days / 90 / a year / all" while looking at the count
// it produces, with no round trip and no second query that could disagree with
// the one the review itself runs. Both sides call findComparableRuns.

export async function GET(req: NextRequest) {
  // Read-only, but it lists private runs by model and date — the same reason the
  // Arena and the deck route are admin-only. On the public deploy it 404s.
  const denied = adminGate();
  if (denied) return denied;

  const arenaSessionId = req.nextUrl.searchParams.get("arenaSessionId");
  if (!arenaSessionId) return badRequest("arenaSessionId is required");

  const runs = await prisma.run.findMany({
    where: { arenaSessionId, status: "completed" },
    orderBy: { createdAt: "asc" },
    include: { artifacts: true },
  });

  if (runs.length === 0) {
    return NextResponse.json({
      maxEntrants: MAX_REVIEW_ENTRANTS,
      currentCount: 0,
      available: [],
      focus: { size: FOCUS_SIZE, pinned: null, candidates: [], suggested: [] },
    });
  }

  // One per model, exactly as the review route resolves its entrants.
  const byModel = new Map<string, (typeof runs)[number]>();
  for (const run of runs) byModel.set(run.model, run);
  const latest = [...byModel.values()];

  const available = await findComparableRuns({
    challengeId: runs[0].challengeId,
    arenaSessionId,
    versionIds: [...new Set(latest.map((r) => r.challengeVersionId))],
    inputKey: inputKeyOf(latest[0]),
    exclude: new Set(latest.map((r) => r.model)),
  });

  // Every model with a comparable answer, this round and earlier ones, for the
  // focused review's picker. The pinned model is the newest arrival in this
  // round: the one the round was most recently extended for.
  const facts = await catalogFacts([...latest.map((r) => r.model), ...available.map((r) => r.model)]);
  const toCandidate = (model: string, answeredAt: Date, inCurrentRound: boolean): FocusCandidate => {
    const f = facts.get(model);
    return {
      model,
      outputPerM: f?.outputPerM ?? null,
      releasedAt: f?.releasedAt ?? null,
      availableOnOpenRouter: f?.availableOnOpenRouter ?? false,
      inCurrentRound,
      answeredAt: answeredAt.toISOString(),
      excludedBecause: null,
    };
  };
  const candidates = classifyCandidates([
    ...latest.map((r) => toCandidate(r.model, r.createdAt, true)),
    ...available.map((r) => toCandidate(r.model, r.createdAt, false)),
  ]);
  const pinned = [...latest].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0].model;

  return NextResponse.json({
    focus: {
      size: FOCUS_SIZE,
      pinned,
      candidates,
      suggested: suggestFocus(candidates, { pinned }),
    },
    maxEntrants: MAX_REVIEW_ENTRANTS,
    currentCount: latest.length,
    // Newest first, which is also the order the cap fills from — so the panel's
    // list reads top-down as "these get in first".
    available: available.map((r) => ({
      runId: r.runId,
      model: r.model,
      arenaSessionId: r.arenaSessionId,
      createdAt: r.createdAt.toISOString(),
    })),
  });
}
