import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { adminGate } from "@/lib/adminGuard";
import { readJson, badRequest } from "@/lib/apiErrors";
import { devLog } from "@/lib/devLog";
import { safeParseJson } from "@/lib/roundReview";
import { collectQueuedReview } from "@/lib/roundReviewRun";
import { fireReview } from "@/lib/fireReview";

// The Round Review — one judge model reads a whole Arena fan-out.
// Design: docs/design/20260808_META_EVALUATION_AND_ROUND_SLIDESHOW.md
//
// GET   /api/reviews?arenaSessionId=…  → the latest review for that fan-out
// POST  /api/reviews                   → run a new one (lib/fireReview.ts)
// PATCH /api/reviews                   → save the operator's correction note
//
// A review reaches its judge by one of two endpoints, decided per firing by
// decideReviewTransport() — synchronously, or through the OpenRouter Batch API
// at half price and up to a day's wait. Batch is the default; see that function
// for the rule and lib/roundReviewRun.ts for the machinery. The two paths share
// finishReview(), so a batched deck is assembled under exactly the same salvage
// and quote-verification rules as a live one.
//
// Nothing here writes to Run.finalScore. That is the whole point of the
// feature's design and it must stay true: the judge's ranking is a prediction to
// be compared against the human score, not a source for it.

export async function GET(req: NextRequest) {
  const arenaSessionId = req.nextUrl.searchParams.get("arenaSessionId");
  if (!arenaSessionId) return badRequest("arenaSessionId is required");

  // ?all=1 — every review this round has had, newest first, for the panel's
  // "Past reviews" list. A round collects several once focused reviews and
  // re-runs exist, and only the newest one is shown above it.
  if (req.nextUrl.searchParams.get("all")) {
    const rows = await prisma.sessionReview.findMany({
      where: { arenaSessionId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        createdAt: true,
        status: true,
        judgeModel: true,
        judgeReasoningEffort: true,
        costUsd: true,
        historyCount: true,
        hookLine: true,
        entrantRunIds: true,
      },
    });
    const runIds = rows.flatMap((r) => safeParseJson<string[]>(r.entrantRunIds, []));
    const runs = await prisma.run.findMany({
      where: { id: { in: [...new Set(runIds)] } },
      select: { id: true, model: true },
    });
    const modelOf = new Map(runs.map((r) => [r.id, r.model]));
    return NextResponse.json(
      rows.map(({ entrantRunIds, ...r }) => ({
        ...r,
        models: safeParseJson<string[]>(entrantRunIds, [])
          .map((id) => modelOf.get(id))
          .filter((m): m is string => Boolean(m))
          .sort(),
      }))
    );
  }

  const review = await prisma.sessionReview.findFirst({
    where: { arenaSessionId },
    orderBy: { createdAt: "desc" },
  });

  // A queued review is one waiting on the Batch API. Checking here is what makes
  // the panel's poll work at all: this app runs locally, there is no background
  // worker, and the alternative is a deck that exists at OpenRouter for hours
  // before anybody thinks to run `pnpm batch-poll`. Collecting is idempotent and
  // costs one GET against a batch that is usually still running.
  if (review?.status === "queued") {
    const outcome = await collectQueuedReview(review.id);
    if (outcome.state !== "waiting") {
      const settled = await prisma.sessionReview.findUnique({ where: { id: review.id } });
      return NextResponse.json(settled ?? review);
    }
    return NextResponse.json({ ...review, queuedDetail: outcome.detail });
  }

  return NextResponse.json(review ?? null);
}

/**
 * Save the operator's correction note.
 *
 * The one field on a review a model never writes. The judge publishes to the
 * public site and it does get things wrong there — so the alternative to a
 * correction is deleting the review or letting the error stand, and both are
 * worse. Separate from POST because a correction must never imply re-running
 * the judge: the note usually exists *because* of what this particular review
 * said, and regenerating would throw away the thing being corrected.
 */
export async function PATCH(req: NextRequest) {
  const denied = adminGate();
  if (denied) return denied;

  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");

  const { id, operatorNote } = body as { id?: string; operatorNote?: string };
  if (!id) return badRequest("id is required");
  if (operatorNote !== undefined && typeof operatorNote !== "string") {
    return badRequest("operatorNote must be a string");
  }

  const existing = await prisma.sessionReview.findUnique({ where: { id } });
  if (!existing) return badRequest("No such review");

  // Empty string clears the note rather than storing a blank one, so the UI's
  // "is there a correction?" test stays a simple null check.
  const note = (operatorNote ?? "").trim();

  const updated = await prisma.sessionReview.update({
    where: { id },
    data: { operatorNote: note || null },
  });

  devLog.info("reviews", note ? "operator note saved" : "operator note cleared", {
    review: id,
    chars: note.length,
  });

  return NextResponse.json(updated);
}
export async function POST(req: NextRequest) {
  const denied = adminGate();
  if (denied) return denied;

  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");

  // The whole firing lives in lib/fireReview.ts, shared with `pnpm review-rounds`.
  const { status, body: reply } = await fireReview(body as Record<string, unknown>);
  return NextResponse.json(reply, { status });
}
