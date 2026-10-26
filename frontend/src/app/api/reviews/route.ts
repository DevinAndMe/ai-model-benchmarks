import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { adminGate } from "@/lib/adminGuard";
import { readJson, badRequest } from "@/lib/apiErrors";
import { devLog } from "@/lib/devLog";
import {
  runModel,
  resolveReasoningEffort,
  summarizeRunModelError,
  formatRunModelError,
} from "@/lib/openrouter";
import { parseReasoningEffort, isReasoningEffort } from "@/lib/reasoningEffort";
import { resolveInputMedia, type RunInputMedia } from "@/lib/runExecution";
import {
  JUDGE_SYSTEM_PROMPT,
  type EvidenceMode,
  blindEntrants,
  buildJudgeUserMessage,
  capabilityLine,
  decideReviewTransport,
  estimatePromptTokens,
  resolveJudgeModel,
  safeParseJson,
  type ReviewEntrant,
} from "@/lib/roundReview";
import {
  collectQueuedReview,
  finishReview,
  submitReviewToBatch,
} from "@/lib/roundReviewRun";
import { batchPricing } from "@/lib/openrouterBatch";
import {
  MAX_REVIEW_ENTRANTS,
  findComparableRuns,
  inputKeyOf,
  selectEntrants,
  sinceFromDays,
  toEntrant,
} from "@/lib/reviewHistory";
import type { AudioVerdict } from "@/lib/models";

// The Round Review — one judge model reads a whole Arena fan-out.
// Design: 20260808_META_EVALUATION_AND_ROUND_SLIDESHOW.md
//
// GET   /api/reviews?arenaSessionId=…  → the latest review for that fan-out
// POST  /api/reviews                   → run a new one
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

/**
 * Default ceiling for a judge's reply — the deck plus commentary, never a full
 * rewrite of the answers. `Challenge.reviewMaxTokens` overrides it per challenge.
 *
 * Raised from 6,000 after a measured failure: on `translate-video-titles` (nine entrants,
 * fifty rows each) Opus filled 6,000 tokens and stopped in the middle of its
 * eighth slide, and the round came back as "The judge's reply was not valid
 * review JSON" with a nearly complete deck sitting unread in the response body.
 * A judge is a reasoning model reading every answer in the round; its thinking is
 * billed against this same number, so the floor has to clear thinking *plus* a
 * nine-slide deck. Two things now stand between that and a lost round: this
 * number, and the salvage below.
 *
 * Raised again to 32,000, deliberately far past what a deck needs. The judge is
 * the one call in the app with no cheap retry: it reads every answer in the round,
 * so re-running it costs the whole round's input again, and a truncated deck is
 * discovered *after* paying for it. An unused ceiling is free — billing is per
 * token produced — so the only thing a generous number costs is a scarier
 * worst-case estimate, and there is no worst-case estimate on a review.
 */
const JUDGE_MAX_TOKENS = 32000;

/** Low but not zero: this is a judgement call, not a retrieval task. */
const JUDGE_TEMPERATURE = 0.4;

/**
 * Coerce a stored probe verdict. Anything unrecognised becomes null — "never
 * probed", which capabilityLine reports as untested rather than as a finding.
 */
function asAudioVerdict(raw: string | null): AudioVerdict {
  return raw === "hears" || raw === "deaf" || raw === "unclear" ? raw : null;
}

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

  const {
    arenaSessionId,
    judgeModel: judgeOverride,
    reasoningEffort: effortOverride,
    includeHistory,
    historyDays,
    focusModels,
    transport: requestedTransport,
  } = body as {
    arenaSessionId?: string;
    judgeModel?: string;
    /**
     * How hard the judge is asked to think, for this firing only. Same
     * precedence as judgeModel above: an override here beats the challenge's
     * `reviewReasoningEffort`, which beats null (send nothing, provider default).
     */
    reasoningEffort?: string | null;
    /** Reach back into earlier fan-outs of this same challenge (§12). */
    includeHistory?: boolean;
    /** How far back, in days. 0 / null means "no cutoff — every comparable round". */
    historyDays?: number | null;
    /**
     * Judge only these models (see lib/reviewFocus.ts). Each one's answer is taken
     * from this round or, failing that, the newest comparable earlier round —
     * the history checkbox and window do not apply. Empty or absent means
     * every answer, as before.
     */
    focusModels?: string[];
    /** "sync" runs the judge now at full price; absent lets decideReviewTransport choose. */
    transport?: "sync" | "batch";
  };
  if (!arenaSessionId) return badRequest("arenaSessionId is required");
  if (requestedTransport !== undefined && requestedTransport !== "sync" && requestedTransport !== "batch") {
    return badRequest('transport must be "sync" or "batch"');
  }
  if (
    focusModels !== undefined &&
    (!Array.isArray(focusModels) || focusModels.some((m) => typeof m !== "string"))
  ) {
    return badRequest("focusModels must be an array of model ids");
  }
  const focus = focusModels?.length ? new Set(focusModels) : null;

  // Everything in one fan-out shares a challenge, so the first run settles it.
  // Only completed runs are reviewable: a failed run has an errorMessage, not an
  // answer, and feeding "(no text returned)" to a judge invites it to invent a
  // critique of a model that never spoke.
  const runs = await prisma.run.findMany({
    where: { arenaSessionId, status: "completed" },
    orderBy: { createdAt: "asc" },
    include: {
      turns: { orderBy: { turnNumber: "desc" }, take: 1 },
      artifacts: true,
      challenge: { include: { benchmark: true } },
      challengeVersion: true,
    },
  });

  if (runs.length === 0) {
    return badRequest("No completed runs in that session");
  }

  const challenge = runs[0].challenge;

  // One run per model — a retry supersedes the original, matching how the Arena
  // itself collapses columns on restore.
  const byModel = new Map<string, (typeof runs)[number]>();
  for (const run of runs) byModel.set(run.model, run);
  const latest = [...byModel.values()];

  // Earlier fan-outs of the same challenge, when asked for. The comparability
  // rules live in reviewHistory.ts and are strict on purpose: same challenge
  // version, same input media, one answer per model. A cross-round review that
  // quietly ranked answers to two different questions would be worse than not
  // having the feature. See §12.
  const since = focus ? null : sinceFromDays(historyDays);
  const current = latest
    .map((run) => toEntrant(run, false))
    .filter((e) => !focus || focus.has(e.model));
  const comparable =
    includeHistory || focus
    ? await findComparableRuns({
        challengeId: challenge.id,
        arenaSessionId,
        versionIds: [...new Set(latest.map((r) => r.challengeVersionId))],
        inputKey: inputKeyOf(latest[0]),
        exclude: new Set(latest.map((r) => r.model)),
      })
    : [];
  const selection = selectEntrants(
    current,
    comparable.filter((e) => !focus || focus.has(e.model)),
    { since, maxEntrants: MAX_REVIEW_ENTRANTS }
  );
  if (selection.entrants.length === 0) {
    return badRequest("None of the chosen models has a comparable answer for this round");
  }

  // Deliberately *not* told to the judge that some answers are older. The prompt
  // and the input are identical by construction, so an older answer is exactly
  // as comparable as a fresh one — and "this one is from six months ago" is a
  // cue a judge would happily read as "this one is from a worse model". The
  // dates belong on the deck, where the audience can see them, not in the
  // ranking's inputs.
  const entrants: ReviewEntrant[] = selection.entrants.map((e) => ({
    runId: e.runId,
    model: e.model,
    response: e.response,
    images: e.images,
  }));

  if (selection.history.length) {
    devLog.info("reviews", `pulling in ${selection.history.length} entrants from earlier rounds`, {
      session: arenaSessionId,
      since: since?.toISOString() ?? "no cutoff",
      droppedForCap: selection.droppedForCap,
      droppedForDate: selection.droppedForDate,
    });
  }

  const judge = resolveJudgeModel(
    judgeOverride?.trim() || challenge.reviewModel,
    challenge.benchmark.reviewModel
  );

  // How hard the judge thinks. Validated before anything is created or spent, so
  // a typo is a 400 rather than a review quietly fired at the wrong effort — and
  // a review is the one call with no cheap retry (it re-reads every answer in
  // the round). Resolved against the *judge's* catalog row, not the entrants':
  // the judge is the instrument here.
  const requestedJudgeEffort = parseReasoningEffort(effortOverride);
  if ("error" in requestedJudgeEffort) {
    return badRequest(`reasoningEffort ${requestedJudgeEffort.error}`);
  }
  const judgeEffort = await resolveReasoningEffort(
    judge,
    requestedJudgeEffort.value,
    isReasoningEffort(challenge.reviewReasoningEffort)
      ? challenge.reviewReasoningEffort
      : null
  );

  // The prompt the runs actually answered. Reading it off the live challenge
  // would misrepresent an older fan-out whose prompt has since been edited —
  // the version snapshot exists for exactly this.
  const openingPrompt =
    runs[0].challengeVersion?.openingPrompt ?? challenge.openingPrompt ?? "";

  // What the entrants were shown. Every run in a fan-out carries its own
  // Artifact row for the *same* shared frame/clip (see ARENA_FEATURE_DOCUMENTATION
  // §8j), so dedupe by URL or a six-model round would forward six copies of one
  // video and bill for all of them.
  const inputMedia: RunInputMedia = { imageUrls: [], videoUrls: [], audioUrls: [] };
  const seenUrls = new Set<string>();
  for (const a of latest.flatMap((r) => r.artifacts)) {
    if (!a.url || seenUrls.has(a.url)) continue;
    let isInput = false;
    try {
      isInput = JSON.parse(a.metadata ?? "{}").role === "input";
    } catch {
      isInput = false;
    }
    if (!isInput) continue;
    seenUrls.add(a.url);
    if (a.type === "image") inputMedia.imageUrls.push(a.url);
    else if (a.type === "video") inputMedia.videoUrls.push(a.url);
    else if (a.type === "audio") inputMedia.audioUrls.push(a.url);
  }

  const needs: string[] = [];
  if (inputMedia.imageUrls.length) needs.push("image");
  if (inputMedia.videoUrls.length) needs.push("video");
  if (inputMedia.audioUrls.length) needs.push("audio");

  // What this judge can actually receive. Read off the cached catalog rather
  // than assumed: an unknown model (a manual row, a script/… provider) comes
  // back text-only, which is the safe direction to be wrong in — the judge is
  // then told it cannot see, rather than being handed media it will choke on.
  //
  // Must be resolved before anything below reads it. It previously sat after
  // judgeSeesInput and the only use was inside an arrow function, so TypeScript
  // couldn't see the temporal dead zone and it failed at runtime instead.
  const judgeRow = await prisma.openRouterModel.findUnique({
    where: { id: judge },
    select: { inputModalities: true },
  });
  let judgeModalities: string[] = [];
  try {
    judgeModalities = JSON.parse(judgeRow?.inputModalities ?? "[]") as string[];
  } catch {
    judgeModalities = [];
  }

  // Can this judge take what the entrants were given? If not, the input is
  // withheld and the judge is told so in the strongest terms the prompt has —
  // a blind judge on a perception challenge ranks confident fabrication first,
  // which is the opposite of what that challenge measures.
  const judgeSeesInput = needs.length > 0 && needs.every((m) => judgeModalities.includes(m));
  const evidenceMode: EvidenceMode =
    needs.length === 0 ? "no-input" : judgeSeesInput ? "input-seen" : "input-withheld";

  const inputKind: "video" | "audio" | "image" | null =
    inputMedia.videoUrls.length > 0
      ? "video"
      : inputMedia.audioUrls.length > 0
        ? "audio"
        : inputMedia.imageUrls.length > 0
          ? "image"
          : null;

  const inputDescription =
    inputKind === "video"
      ? "a video clip"
      : inputKind === "audio"
        ? "an audio clip"
        : inputKind === "image"
          ? "a still image"
          : undefined;

  // What each entrant could actually perceive of that input.
  //
  // Without this the judge assumes every entrant got the same evidence, and on
  // the first live clip round it faceplanted the one model that honestly
  // reported it heard no audio — while that model is *probed deaf*. The probe
  // data has been sitting in the catalog since `pnpm probe-audio`; it just was
  // not reaching the judge. See capabilityLine() for the full reasoning.
  //
  // A model missing from the catalog (manual row, script/… provider) simply
  // gets no note, which reads as "nothing special about this entrant" — the
  // safe direction: it restores the old behaviour for that one entrant rather
  // than asserting a capability nobody verified.
  const entrantRows = await prisma.openRouterModel.findMany({
    where: { id: { in: entrants.map((e) => e.model) } },
    select: {
      id: true,
      inputModalities: true,
      audioInVideo: true,
      audioStandalone: true,
    },
  });
  const rowByModel = new Map(entrantRows.map((r) => [r.id, r]));

  for (const entrant of entrants) {
    const row = rowByModel.get(entrant.model);
    if (!row) continue;
    let modalities: string[] = [];
    try {
      modalities = JSON.parse(row.inputModalities ?? "[]") as string[];
    } catch {
      modalities = [];
    }
    entrant.capability =
      capabilityLine(
        {
          audioInVideo: asAudioVerdict(row.audioInVideo),
          audioStandalone: asAudioVerdict(row.audioStandalone),
          inputModalities: modalities,
        },
        inputKind
      ) ?? undefined;
  }

  const { blinded, blindMap } = blindEntrants(entrants);

  // Images the entrants themselves produced (image-gen challenges) — separate
  // from the input above, and gated only on the judge taking images at all.
  const outputImages = judgeModalities.includes("image")
    ? blinded.flatMap((b) => b.images ?? []).map((url) => ({ source: url, mimeType: null }))
    : [];

  const review = await prisma.sessionReview.create({
    data: {
      arenaSessionId,
      challengeId: challenge.id,
      judgeModel: judge,
      // Written with the row, before the call — so a review that fails still
      // records what it was attempting, exactly as Run.reasoningEffort does.
      judgeReasoningEffort: judgeEffort,
      status: "running",
      blindMap: JSON.stringify(blindMap),
      evidenceMode,
      // Recorded, never re-derived. The deck draws its charts from these exact
      // runs, so a review that reached into earlier rounds still shows the set
      // the judge actually read — and a later fan-out into the same session
      // can't retroactively add a bar to a chart nobody judged.
      entrantRunIds: JSON.stringify(selection.entrants.map((e) => e.runId)),
      historySince: since,
      historyCount: selection.history.length,
    },
  });

  const userMessage = buildJudgeUserMessage(
    {
      challengeTitle: challenge.title,
      challengeType: challenge.type,
      openingPrompt,
      inputDescription,
      evidenceMode,
      // The scoring guide the operator wrote for this challenge. On a knowledge
      // challenge this is the difference between a judge that can check the
      // answers and one that can only agree with the majority of them.
      markingScheme: challenge.details,
      // The answer key, where one exists. Separate from `details` because that
      // column is public and this one must never be — see schema.prisma. A
      // mechanically-scored challenge whose truth lives only in a file on disk
      // leaves the judge grading against its own guesswork.
      judgeNotes: challenge.judgeNotes,
    },
    blinded,
    outputImages.length > 0
  );

  const maxTokens = challenge.reviewMaxTokens ?? JUDGE_MAX_TOKENS;

  // Which endpoint this judge call goes to, and why.
  //
  // `forwardsMedia` is the hard half: the Batch API rejects every image, audio,
  // video and file content part, so a review that shows the judge what the
  // entrants saw has to stay synchronous. `judgeSeesInput` and `outputImages`
  // between them are exactly the two ways media gets onto this request.
  const judgePrices = (await batchPricing([judge])).get(judge);
  const transport = decideReviewTransport({
    now: new Date(),
    forwardsMedia: judgeSeesInput || outputImages.length > 0,
    syncPromptPrice: judgePrices?.syncPrompt ?? null,
    syncCompletionPrice: judgePrices?.syncCompletion ?? null,
    hasBatchVariant: Boolean(judgePrices?.hasBatchVariant),
    promptTokens: estimatePromptTokens(JUDGE_SYSTEM_PROMPT, userMessage),
    requested: requestedTransport ?? null,
  });

  devLog.info(
    "reviews",
    `judging ${entrants.length} entrants with ${judge} (${transport.transport})`,
    {
      session: arenaSessionId,
      promptChars: userMessage.length,
      reasoningEffort: judgeEffort ?? "provider default",
      projectedUsd: transport.projectedUsd,
      reason: transport.reason,
    }
  );

  if (transport.transport === "batch") {
    // Half price, up to 24 hours. Nothing is charged until the batch runs, and
    // nothing about the waiting review depends on this process staying alive:
    // the answer is collected by whoever asks next, either the panel's poll
    // through GET above or `pnpm batch-poll`.
    try {
      const queued = await submitReviewToBatch({
        reviewId: review.id,
        judge,
        systemPrompt: JUDGE_SYSTEM_PROMPT,
        userMessage,
        maxTokens,
        temperature: JUDGE_TEMPERATURE,
        reasoningEffort: judgeEffort,
        transportNote: transport.reason,
      });
      // 202: accepted, not done. The panel reads the status, not the code, but
      // the code should not claim a deck exists.
      return NextResponse.json(queued, { status: 202 });
    } catch (error) {
      // A submission that never landed has cost nothing, so this is a clean
      // failure rather than a half-spent one — but it must not be silent, or the
      // review sits "queued" forever against a batch that does not exist.
      const errMeta = summarizeRunModelError(error);
      devLog.error("reviews", "batch submission failed", error, { session: arenaSessionId });
      const failed = await prisma.sessionReview.update({
        where: { id: review.id },
        data: {
          status: "failed",
          errorMessage: `The judge's request could not be submitted to the batch endpoint: ${formatRunModelError(
            errMeta
          )}`,
        },
      });
      return NextResponse.json(
        { ...failed, details: formatRunModelError(errMeta), upstreamStatus: errMeta.status },
        { status: 500 }
      );
    }
  }

  await prisma.sessionReview.update({
    where: { id: review.id },
    data: { transportNote: transport.reason },
  });

  try {
    // Forward the entrants' own input when the judge can actually take it, so
    // it is checking claims against the media rather than guessing which
    // description sounds most observant. resolveInputMedia is the same helper
    // the run routes use — audio has no URL form on OpenRouter and has to be
    // fetched back off S3 and inlined, which it handles.
    const forwarded = judgeSeesInput
      ? await resolveInputMedia(inputMedia)
      : { inputImages: [], inputVideos: [], inputAudio: [] };

    const result = await runModel({
      model: judge,
      systemPrompt: JUDGE_SYSTEM_PROMPT,
      prompt: userMessage,
      // The challenge's own review budget when it states one — a round of fifty-row
      // JSON answers needs a bigger reply than a round of one-line verdicts.
      maxTokens,
      temperature: JUDGE_TEMPERATURE,
      // Already resolved (and already recorded on the review row) above.
      reasoningEffort: judgeEffort,
      // Entrants' input media (when the judge can see it) plus any images the
      // entrants themselves produced (when it takes images at all).
      ...(forwarded.inputImages.length || outputImages.length
        ? { inputImages: [...forwarded.inputImages, ...outputImages] }
        : {}),
      ...(forwarded.inputVideos.length ? { inputVideos: forwarded.inputVideos } : {}),
      ...(forwarded.inputAudio.length ? { inputAudio: forwarded.inputAudio } : {}),
    });

    // Parsing, salvage, quote verification and the completed row all live in
    // finishReview — shared with the batch path, so a live deck and a batched
    // one are assembled under identical rules.
    const completed = await finishReview({
      reviewId: review.id,
      result,
      blinded,
    });

    if (completed.status !== "completed") {
      // The call succeeded and was paid for; only the shape is wrong. 200, not
      // 500: there is a row to show, and the panel offers its raw text.
      return NextResponse.json(completed, { status: 200 });
    }

    devLog.info("reviews", `review answered in ${result.durationMs ?? "?"}ms`, {
      session: arenaSessionId,
      costUsd: result.costUsd,
    });

    return NextResponse.json(completed, { status: 201 });
  } catch (error) {
    const errMeta = summarizeRunModelError(error);
    devLog.error("reviews", "judge call failed", error, { session: arenaSessionId });

    const failed = await prisma.sessionReview.update({
      where: { id: review.id },
      data: { status: "failed", errorMessage: formatRunModelError(errMeta) },
    });

    return NextResponse.json(
      { ...failed, details: formatRunModelError(errMeta), upstreamStatus: errMeta.status },
      { status: 500 }
    );
  }
}
