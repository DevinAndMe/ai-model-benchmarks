// Getting a Round Review's judge call onto the wire and its answer into the
// database — for both endpoints the judge can be reached on.
//
// ─── Why this file exists ───────────────────────────────────────────────────
//
// A review used to be one synchronous call inside POST /api/reviews: ask the
// judge, parse the reply, write the row, return it. Batching splits that in two.
// The request goes out today and the answer lands within 24 hours, on a
// different process — usually a different day — so the second half has to be
// callable from somewhere that has nothing but a review id.
//
// `finishReview` is that second half, and the synchronous path calls it too.
// That is deliberate and load-bearing: the salvage rules, the quote
// verification and the shape of a completed row are the difference between a
// deck and a lost round, and having two copies of them would mean a batched
// review is quietly reviewed under different rules than a live one.
//
// ─── What a batched review costs you ────────────────────────────────────────
//
// Half the money and up to a day of latency. See decideReviewTransport() in
// lib/roundReview.ts for when that trade is taken.
//
// One thing it does NOT cost: correctness of the entrant set. `blinded` is
// rebuilt at settle time from `entrantRunIds` — the ids recorded on the row when
// the request went out — rather than re-derived from the session. A column that
// lands *after* submission is not in that list and must not be: the judge never
// read it, and quietly verifying quotes against an answer the judge never saw
// would turn a real fabrication into a pass.

import { prisma } from "@/lib/db";
import { devLog } from "@/lib/devLog";
import type { RunModelResult } from "@/lib/openrouter";
import {
  batchCostFromTokens,
  batchPricing,
  describeResultError,
  fetchBatch,
  isTerminal,
  resultToRunModelResult,
  submitBatch,
  type BatchPricing,
  type BatchRequestItem,
} from "@/lib/openrouterBatch";
import {
  MAX_RESPONSE_CHARS,
  extractJsonObject,
  salvageReviewPayload,
  validateReviewPayload,
  verifyQuotes,
  type BlindEntrant,
  type BlindMap,
} from "@/lib/roundReview";
import type { ReasoningEffort } from "@/lib/reasoningEffort";

/** How long a review may sit "queued" with no batch id before it is hopeless. */
const UNSUBMITTED_AFTER_MS = 60 * 60 * 1000;

// ─── Settling ───────────────────────────────────────────────────────────────

/**
 * Rebuild the blinded view the judge was shown, from what the row recorded.
 *
 * `verifyQuotes` needs the exact text each letter stood for, and for a batched
 * review that text is not in memory any more. Two recorded facts are enough:
 * `entrantRunIds` holds the run ids **in the order the letters were assigned**
 * (index 0 is Entrant A) and `blindMap` holds letter → model. Turn rows are
 * immutable once written, so re-reading them returns exactly the strings that
 * went out, and the same MAX_RESPONSE_CHARS truncation is applied here so a
 * quote from the tail of a truncated answer is judged the same way it was sent.
 *
 * Labels are recomputed the same way blindEntrants() assigns them (A, B, … then
 * AA, AB) rather than read off the map, so the two can be checked against each
 * other; a mismatch means the row is not describing the request that was sent
 * and the caller is told rather than shown a silently wrong quote report.
 */
export async function rebuildBlinded(review: {
  id: string;
  entrantRunIds: string | null;
  blindMap: string | null;
}): Promise<{ ok: true; blinded: BlindEntrant[] } | { ok: false; reason: string }> {
  let runIds: string[] = [];
  let blindMap: BlindMap = {};
  try {
    runIds = JSON.parse(review.entrantRunIds ?? "[]") as string[];
    blindMap = JSON.parse(review.blindMap ?? "{}") as BlindMap;
  } catch {
    return { ok: false, reason: "the review's recorded entrant list is not readable" };
  }
  if (!Array.isArray(runIds) || runIds.length === 0) {
    return { ok: false, reason: "the review recorded no entrant run ids" };
  }

  const labels = Object.keys(blindMap);
  if (labels.length !== runIds.length) {
    return {
      ok: false,
      reason: `the review recorded ${runIds.length} entrants but ${labels.length} blind labels`,
    };
  }

  const runs = await prisma.run.findMany({
    where: { id: { in: runIds } },
    select: { id: true, turns: { orderBy: { turnNumber: "desc" }, take: 1 } },
  });
  const byId = new Map(runs.map((r) => [r.id, r]));

  const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const blinded: BlindEntrant[] = [];
  for (let i = 0; i < runIds.length; i++) {
    const label =
      i < LETTERS.length
        ? LETTERS[i]
        : LETTERS[Math.floor(i / LETTERS.length) - 1] + LETTERS[i % LETTERS.length];
    if (!(label in blindMap)) {
      return { ok: false, reason: `the review's blind map has no entry for entrant ${label}` };
    }
    const full = byId.get(runIds[i])?.turns[0]?.response ?? "";
    const truncated = full.length > MAX_RESPONSE_CHARS;
    blinded.push({
      label,
      response: truncated ? full.slice(0, MAX_RESPONSE_CHARS) : full,
      truncated,
    });
  }

  return { ok: true, blinded };
}

/**
 * Turn a judge's reply into a finished review row — the one place that decides
 * whether a round produced a deck.
 *
 * Strict validation first. If the reply is merely unfinished — the common
 * failure, and the one that used to cost a whole segment — it is rebuilt and
 * carries a note saying so. A reply in the *wrong shape* still fails, because
 * that is a different finding and not something bracket-closing can fix.
 *
 * A failure here is still a `completed`-cost event: the call was paid for and
 * only the shape is wrong, so the raw text is kept. The panel offers it
 * verbatim, which is the only way to fix a prompt against a real example.
 */
export async function finishReview(opts: {
  reviewId: string;
  result: RunModelResult;
  blinded: BlindEntrant[];
  logTag?: string;
}) {
  const logTag = opts.logTag ?? "reviews";
  const { result } = opts;

  let parsed = validateReviewPayload(extractJsonObject(result.response));
  let recoveryNote: string | null = null;
  if (!parsed) {
    const salvaged = salvageReviewPayload(result.response, result.finishReason);
    if (salvaged) {
      parsed = salvaged.payload;
      recoveryNote = salvaged.note;
    }
  }

  if (!parsed) {
    devLog.warn(logTag, "judge reply did not validate — keeping raw text", {
      review: opts.reviewId,
      finishReason: result.finishReason,
      chars: result.response.length,
    });
    return prisma.sessionReview.update({
      where: { id: opts.reviewId },
      data: {
        status: "failed",
        errorMessage:
          result.finishReason === "length"
            ? `The judge ran out of room (${result.outputTokens.toLocaleString()} tokens) and what arrived could not be rebuilt into a review. Raise this challenge's review budget and try again — the raw reply is below.`
            : "The judge's reply was not valid review JSON.",
        rawResponse: result.response,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        costUsd: result.costUsd,
      },
    });
  }

  const { checks, payload } = verifyQuotes(parsed, opts.blinded);
  const { hookLine, slides, ...sections } = payload;

  const completed = await prisma.sessionReview.update({
    where: { id: opts.reviewId },
    data: {
      status: "completed",
      hookLine,
      sections: JSON.stringify(sections),
      slides: JSON.stringify(slides),
      quoteChecks: JSON.stringify(checks),
      // Null on a clean review, so "was this rebuilt?" stays a simple null check.
      recoveryNote,
      rawResponse: result.response,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      costUsd: result.costUsd,
      errorMessage: null,
    },
  });

  devLog.info(logTag, "review complete", {
    review: opts.reviewId,
    slides: slides.length,
    badQuotes: checks.filter((c) => !c.found).length,
    costUsd: result.costUsd,
  });

  return completed;
}

async function failReview(reviewId: string, message: string) {
  return prisma.sessionReview.update({
    where: { id: reviewId },
    data: { status: "failed", errorMessage: message },
  });
}

// ─── Submitting ─────────────────────────────────────────────────────────────

/**
 * Send a judge call to the Batch API and park the review on it.
 *
 * One review is one batch of one request — there is nothing to group with it,
 * since a review is fired per fan-out by a human clicking a button. The
 * `custom_id` is the review's own id, so the result addresses its row directly
 * and nothing has to be kept in sync with reality; "what is outstanding" is the
 * query `status: "queued"`.
 *
 * The row is flipped to "queued" only *after* the submission returns an id. A
 * process killed in between leaves a queued review with no batch id, which
 * `collectQueuedReviews` reaps after an hour — the same shape, and the same
 * reasoning, as a run left in that window.
 */
export async function submitReviewToBatch(opts: {
  reviewId: string;
  judge: string;
  systemPrompt: string;
  userMessage: string;
  maxTokens: number;
  temperature: number;
  reasoningEffort: ReasoningEffort | null;
  transportNote: string;
  logTag?: string;
}) {
  const logTag = opts.logTag ?? "reviews";

  const request: BatchRequestItem = {
    custom_id: opts.reviewId,
    body: {
      messages: [
        { role: "system", content: opts.systemPrompt },
        { role: "user", content: opts.userMessage },
      ],
      max_tokens: opts.maxTokens,
      temperature: opts.temperature,
      ...(opts.reasoningEffort ? { reasoning: { effort: opts.reasoningEffort } } : {}),
    },
  };

  // Marked queued before the network call so a crash mid-submission leaves a row
  // the reaper can find, rather than a "running" review that the next reader
  // reports as a hang.
  await prisma.sessionReview.update({
    where: { id: opts.reviewId },
    data: { status: "queued", transportNote: opts.transportNote },
  });

  const batch = await submitBatch({ model: opts.judge, requests: [request] });

  devLog.info(logTag, `review ${opts.reviewId} queued on batch ${batch.id}`, {
    judge: opts.judge,
    status: batch.status,
    reason: opts.transportNote,
  });

  return prisma.sessionReview.update({
    where: { id: opts.reviewId },
    data: { batchId: batch.id },
  });
}

// ─── Collecting ─────────────────────────────────────────────────────────────

export type CollectOutcome = {
  reviewId: string;
  /** "settled" — an answer landed (which may itself be a failed review). */
  state: "settled" | "waiting" | "failed";
  detail: string;
};

/**
 * Try to finish one queued review. Idempotent and safe to call as often as you
 * like: a review that is no longer queued is left exactly as it is.
 *
 * A batch that cannot be *reached* leaves the review queued rather than failing
 * it. The alternative is throwing away an answer already paid for because of a
 * network blip.
 */
export async function collectQueuedReview(
  reviewId: string,
  logTag = "reviews.collect"
): Promise<CollectOutcome> {
  const review = await prisma.sessionReview.findUnique({ where: { id: reviewId } });
  if (!review) return { reviewId, state: "failed", detail: "no such review" };
  if (review.status !== "queued") {
    return { reviewId, state: "settled", detail: `already ${review.status}` };
  }

  if (!review.batchId) {
    const age = Date.now() - review.createdAt.getTime();
    if (age < UNSUBMITTED_AFTER_MS) {
      return { reviewId, state: "waiting", detail: "submitted, waiting for a batch id" };
    }
    await failReview(
      review.id,
      "Queued for the batch API but never submitted — the process exited between " +
        "creating the review and sending the batch. Fire the review again."
    );
    return { reviewId, state: "failed", detail: "never submitted" };
  }

  let state;
  try {
    state = await fetchBatch(review.batchId);
  } catch (err) {
    return {
      reviewId,
      state: "waiting",
      detail: `batch could not be fetched (${err instanceof Error ? err.message : String(err)})`,
    };
  }

  if (!isTerminal(state.status)) {
    const { total, completed } = state.requestCounts;
    return {
      reviewId,
      state: "waiting",
      detail: `${state.status} · ${completed}/${total} done`,
    };
  }

  if (state.status !== "completed") {
    // failed / expired / cancelled: there are no results and there never will be.
    const message = `The judge's batch ${state.status}${
      state.error ? ` — ${JSON.stringify(state.error).slice(0, 200)}` : ""
    }. Nothing was charged for an answer that never arrived; fire the review again.`;
    await failReview(review.id, message);
    return { reviewId, state: "failed", detail: message };
  }

  const item = (state.results ?? []).find((r) => r.custom_id === review.id);
  if (!item) {
    const message = `Batch ${review.batchId} completed without returning a result for this review.`;
    await failReview(review.id, message);
    return { reviewId, state: "failed", detail: message };
  }

  if (item.error || !item.response) {
    const message = describeResultError(item);
    await failReview(review.id, message);
    devLog.warn(logTag, `review ${review.id} failed inside its batch`, { message });
    return { reviewId, state: "failed", detail: message };
  }

  const rebuilt = await rebuildBlinded(review);
  if (!rebuilt.ok) {
    // The answer is here and was paid for, so it is kept as raw text — but it
    // cannot be turned into a deck, because without the entrants there is
    // nothing to verify the quotes against and an unverified quote is exactly
    // what this feature refuses to put on screen.
    await prisma.sessionReview.update({
      where: { id: review.id },
      data: {
        status: "failed",
        errorMessage: `The judge answered, but the round could not be reassembled to check its quotes: ${rebuilt.reason}. The raw reply is below.`,
        rawResponse:
          typeof (item.response.body as { choices?: unknown })?.choices === "object"
            ? JSON.stringify(item.response.body)
            : null,
      },
    });
    return { reviewId, state: "failed", detail: rebuilt.reason };
  }

  // Priced off the judge's own `:batch` catalog row and this result's actual
  // token counts — the same arithmetic the batched runs use. `usage.cost` on the
  // result wins when the provider populated it.
  const pricing = await judgePricing(review.judgeModel);
  const result = resultToRunModelResult(item, {
    fallbackCost: ({ inputTokens, outputTokens }) =>
      batchCostFromTokens(pricing, inputTokens, outputTokens),
  });

  const settled = await finishReview({
    reviewId: review.id,
    result,
    blinded: rebuilt.blinded,
    logTag,
  });

  return {
    reviewId,
    state: "settled",
    detail: settled.status === "completed" ? "deck written" : (settled.errorMessage ?? "failed"),
  };
}

/** Every review still waiting on a batch. */
export async function collectQueuedReviews(logTag?: string): Promise<CollectOutcome[]> {
  const queued = await prisma.sessionReview.findMany({
    where: { status: "queued" },
    select: { id: true },
    orderBy: { createdAt: "asc" },
  });
  const out: CollectOutcome[] = [];
  for (const q of queued) out.push(await collectQueuedReview(q.id, logTag));
  return out;
}

async function judgePricing(judge: string): Promise<BatchPricing> {
  const map = await batchPricing([judge]);
  return (
    map.get(judge) ?? {
      syncPrompt: null,
      syncCompletion: null,
      batchPrompt: null,
      batchCompletion: null,
      hasBatchVariant: false,
    }
  );
}
