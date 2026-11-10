import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/db";
import { storeGeneratedImage } from "@/lib/s3";
import { devLog } from "@/lib/devLog";
import { persistHtmlArtifacts } from "@/lib/htmlArtifact";
import { spoolResult, markSpoolError, clearSpool } from "@/lib/runSpool";
import { inlineAudioFromUrls } from "@/lib/mediaInput";
import {
  runModel,
  resolveModalities,
  resolveReasoningEffort,
  resolveMaxTokens,
  summarizeRunModelError,
  formatRunModelError,
  upstreamProviderName,
  DEFAULT_MAX_OUTPUT_TOKENS,
} from "@/lib/openrouter";
import type { RunModelResult, RunModelErrorMeta } from "@/lib/openrouter";
import { isReasoningEffort, type ReasoningEffort } from "@/lib/reasoningEffort";
import { isScriptModel, runScriptModel } from "@/lib/scriptModels";
import { runVideoModel, videoJobBilling } from "@/lib/openrouter";
import { getVideoModelSpec } from "@/lib/videoModels";
import { resolveVideoSettings } from "@/lib/videoGeneration";
import {
  assertBatchable,
  describeResultError,
  resultToRunModelResult,
  type BatchRequestItem,
  type BatchResultItem,
} from "@/lib/openrouterBatch";
import {
  COMPOSITE_SPEND_CAP_ERROR,
  compositeTakes,
  compositeTurnNumber,
  fitToContext,
  parseCompositeMeta,
  parseCompositePrompt,
  type CompositeHost,
  type CompositeMeta,
} from "@/lib/composite";

// Shared persistence for "the first turn of an OpenRouter run finished".
// Used by POST /api/runs (blocking) and POST /api/runs/stream (SSE) so the two
// paths can never drift: turn row, output-image artifacts, aggregated run
// metrics, and the include shape the Arena depends on all live here.
//
// `executeRun` at the bottom of this file is the same idea one level up: the
// whole "one challenge, one model, start to finish" lifecycle, shared by the
// route and the headless batch runner.

export const RUN_INCLUDE = {
  challenge: { select: { title: true, slug: true, type: true, scoringMethod: true } },
  turns: { include: { artifacts: true } },
  artifacts: true,
  tags: { include: { tag: true } },
} as const;

// ─── Input media ────────────────────────────────────────────────────────────
//
// What the caller attached to the opening prompt: a grabbed frame, an uploaded
// still, a video clip, an audio clip. All public https URLs (the browser
// uploads to S3 first, then posts the URLs), so the run rows record exactly
// what was sent and a restored Arena session can re-send it without re-upload.
//
// Lives here rather than in either route because both run routes parse it,
// persist it, and hand it to the model identically — the same reason
// persistFirstTurn is shared.

export type RunInputMedia = {
  imageUrls: string[];
  videoUrls: string[];
  audioUrls: string[];
};

function urlList(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((u: unknown): u is string => typeof u === "string" && u.length > 0)
    : [];
}

export function readInputMedia(body: Record<string, unknown>): RunInputMedia {
  return {
    imageUrls: urlList(body.inputImageUrls),
    videoUrls: urlList(body.inputVideoUrls),
    audioUrls: urlList(body.inputAudioUrls),
  };
}

export function countInputMedia(media: RunInputMedia): number {
  return media.imageUrls.length + media.videoUrls.length + media.audioUrls.length;
}

// Persist the inputs as run artifacts up front, so what the model was shown is
// preserved even if the completion later fails. metadata.role = "input"
// distinguishes these from model-generated output artifacts, and they're
// run-level (no turnId) — the Arena's session restore relies on both facts.
export async function persistInputMedia(runId: string, media: RunInputMedia): Promise<void> {
  const groups: Array<{ type: "image" | "video" | "audio"; noun: string; urls: string[] }> = [
    { type: "image", noun: "image", urls: media.imageUrls },
    { type: "video", noun: "video", urls: media.videoUrls },
    { type: "audio", noun: "audio", urls: media.audioUrls },
  ];

  for (const group of groups) {
    for (let i = 0; i < group.urls.length; i++) {
      await prisma.artifact.create({
        data: {
          runId,
          type: group.type,
          url: group.urls[i],
          label:
            group.urls.length > 1
              ? `Input ${group.noun} ${i + 1}`
              : `Input ${group.noun}`,
          metadata: JSON.stringify({ role: "input" }),
        },
      });
    }
  }
}

// Turn the attached URLs into the shape runModel/runModelStream want. Images and
// video pass through as URLs; audio is fetched and base64-inlined here because
// OpenRouter accepts no URL form for it (see lib/mediaInput.ts). Any failure
// throws before the model is called, so it surfaces as a normal run error.
export async function resolveInputMedia(media: RunInputMedia) {
  return {
    inputImages: media.imageUrls.map((url) => ({ source: url, mimeType: null })),
    inputVideos: media.videoUrls.map((url) => ({ source: url, mimeType: null })),
    inputAudio: await inlineAudioFromUrls(media.audioUrls),
  };
}

export async function persistFirstTurn(opts: {
  runId: string;
  model: string;
  openingPrompt: string;
  startedAt: Date | null;
  result: RunModelResult;
  logTag: string;
}) {
  const { runId, model, openingPrompt, startedAt, result, logTag } = opts;

  // Full chat state after this turn. Refinement turns reload this and append.
  const messagesAfterTurn = [
    { role: "user" as const, content: openingPrompt },
    { role: "assistant" as const, content: result.response },
  ];

  const turn = await prisma.turn.create({
    data: {
      runId,
      turnNumber: 1,
      userMessage: openingPrompt,
      response: result.response,
      messages: JSON.stringify(messagesAfterTurn),
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      durationMs: result.durationMs,
      costUsd: result.costUsd,
      openrouterId: result.openrouterId,
      providerName: result.providerName,
      resolvedModel: result.resolvedModel,
      finishReason: result.finishReason,
      rawResponse: JSON.stringify(result.rawResponse),
      startedAt,
      completedAt: new Date(),
    },
  });

  // Persist any images returned by the model. Uploaded to S3 and linked as
  // artifacts on both the run and this turn.
  //
  // An upload is retried before it is given up on, and an image that still
  // cannot be stored is written to disk (see saveUnstoredImages) rather than
  // dropped: it was paid for, and the response that carried it is gone the
  // moment this function returns — rawResponse keeps no image bytes.
  // Clips from a video challenge take the same path; storeImageArtifact files
  // anything with a video/* type as a `video` artifact.
  const media = [...result.images, ...(result.videos ?? [])];
  let storedImages = 0;
  const unstored: Array<{ index: number; source: string; error: string }> = [];
  for (let i = 0; i < media.length; i++) {
    try {
      await storeImageArtifact({
        runId,
        turnId: turn.id,
        turnNumber: turn.turnNumber,
        index: i,
        source: media[i].source,
        model,
        logTag,
      });
      storedImages++;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error uploading generated media";
      devLog.error(logTag, `media ${i + 1} upload failed`, err, { run: runId });
      unstored.push({ index: i, source: media[i].source, error: message });
      await prisma.artifact.create({
        data: {
          runId,
          turnId: turn.id,
          type: "text",
          label: "Image upload failed",
          content: message,
        },
      });
    }
  }

  // An image challenge whose run stored no image has failed, whatever the call
  // returned. Recorded `completed`, it rendered as an empty column and batch-run
  // printed ✓ for it: gemini-nano-banana-2.1 at high effort on
  // contiguous-us-states-map (2026-10-06) stopped at MAX_TOKENS after 1,289
  // reasoning tokens with no image. The turn, tokens and cost stay recorded —
  // the money was spent, and the reasoning is the only explanation there is.
  const { challenge } = await prisma.run.findUniqueOrThrow({
    where: { id: runId },
    select: { challenge: { select: { type: true } } },
  });
  // The same rule for a video challenge: a run with no stored clip failed.
  const noun = challenge.type === "video" ? "video" : "image";
  let missingImage: string | null = null;
  if ((challenge.type === "image" || challenge.type === "video") && storedImages === 0) {
    if (unstored.length > 0) {
      const file = saveUnstoredImages({ runId, turnId: turn.id, model, images: unstored });
      missingImage =
        `The model returned ${unstored.length === 1 ? `a ${noun}` : `${unstored.length} ${noun}s`} ` +
        `but storing it failed: ${unstored[0].error}. Saved to ${file}; ` +
        "`pnpm reupload-images` stores it and marks the run completed.";
    } else {
      missingImage = describeMissingImage(result, noun);
    }
  }

  // A complete HTML document in the answer becomes a renderable artifact, so a
  // code challenge's output can be *seen* rather than read as source. No-op for
  // answers that aren't pages — see lib/htmlArtifact.ts.
  await persistHtmlArtifacts({
    runId,
    turnId: turn.id,
    turnNumber: turn.turnNumber,
    model,
    response: result.response,
    logTag,
  });

  // Update the run with aggregated metrics.
  const completedAt = new Date();
  const updatedRun = await prisma.run.update({
    where: { id: runId },
    data: {
      status: missingImage ? "failed" : "completed",
      errorMessage: missingImage,
      completedAt,
      // Null, not 0, when there is no start time to subtract from. `startedAt`
      // is null for exactly one caller — settleRunFromBatch, which passes it
      // deliberately because the submission-to-collection interval is queue
      // wait, not model time. Subtracting completedAt from itself turned that
      // "unknown" into a hard 0, and every screen in the app rendered it as
      // `0.0s`: a batched column claimed an instant answer next to columns that
      // took a minute. Null is what "we did not measure this" looks like, and
      // it is already what every read site renders as "—".
      durationMs: startedAt ? completedAt.getTime() - startedAt.getTime() : null,
      totalInputTokens: result.inputTokens,
      totalOutputTokens: result.outputTokens,
      totalCostUsd: result.costUsd,
      openrouterId: result.openrouterId,
      providerName: result.providerName,
      resolvedModel: result.resolvedModel,
      finishReason: result.finishReason,
    },
    include: RUN_INCLUDE,
  });

  return { turn, updatedRun, missingImage };
}

/** Upload one generated image and link it to the run and turn, retrying the upload. */
export async function storeImageArtifact(opts: {
  runId: string;
  turnId: string;
  turnNumber: number;
  index: number;
  source: string;
  model: string;
  logTag: string;
}) {
  const { runId, turnId, turnNumber, index, source, model, logTag } = opts;
  let stored: Awaited<ReturnType<typeof storeGeneratedImage>> | undefined;
  for (let attempt = 1; ; attempt++) {
    try {
      const kind = source.startsWith("data:video/") ? "video" : "image";
      stored = await storeGeneratedImage(source, `runs/${runId}`, `${kind}-${turnNumber}-${index + 1}`);
      break;
    } catch (err) {
      if (attempt >= UPLOAD_ATTEMPTS) throw err;
      devLog.warn(logTag, `image ${index + 1} upload attempt ${attempt} failed, retrying`, {
        run: runId,
        error: err instanceof Error ? err.message : String(err),
      });
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
  const type = stored.mimeType.startsWith("video/") ? "video" : "image";
  devLog.info(logTag, `${type} ${index + 1} uploaded → ${stored.key}`, {
    run: runId,
    sizeBytes: stored.sizeBytes,
  });
  await prisma.artifact.create({
    data: {
      runId,
      turnId,
      type,
      url: stored.publicUrl,
      mimeType: stored.mimeType,
      sizeBytes: stored.sizeBytes,
      label: `${model} — ${type} ${index + 1}`,
    },
  });
}

const UPLOAD_ATTEMPTS = 3;

/**
 * Where images that came back but could not be stored are kept until
 * `pnpm reupload-images` stores them. One JSON file per run, holding each
 * image's source exactly as the model returned it (a data URL or an https URL).
 */
export const UNSTORED_IMAGES_DIR = path.join(process.cwd(), "data", "unstored-images");

export type UnstoredImagesFile = {
  runId: string;
  turnId: string;
  model: string;
  savedAt: string;
  images: Array<{ index: number; source: string; error: string }>;
};

function saveUnstoredImages(opts: Omit<UnstoredImagesFile, "savedAt">): string {
  fs.mkdirSync(UNSTORED_IMAGES_DIR, { recursive: true });
  const file = path.join(UNSTORED_IMAGES_DIR, `${opts.runId}.json`);
  const body: UnstoredImagesFile = { ...opts, savedAt: new Date().toISOString() };
  fs.writeFileSync(file, JSON.stringify(body), "utf8");
  return path.relative(process.cwd(), file);
}

/** The failure text for an image or video run that returned none at all. */
function describeMissingImage(result: RunModelResult, noun: "image" | "video" = "image"): string {
  const parts = [
    result.finishReason ? `finish_reason ${result.finishReason}` : null,
    `${result.outputTokens.toLocaleString("en-US")} output tokens`,
    result.reasoningTokens
      ? `${result.reasoningTokens.toLocaleString("en-US")} of them reasoning`
      : null,
  ].filter(Boolean);
  const said = result.response.trim()
    ? ` The model wrote: "${result.response.trim().slice(0, 200)}"`
    : result.refusalText.trim()
      ? ` Refusal: "${result.refusalText.trim().slice(0, 200)}"`
      : "";
  return `No ${noun} returned (${parts.join(", ")}).${said}`;
}

export async function markRunFailed(opts: {
  runId: string;
  startedAt: Date | null;
  errMeta: RunModelErrorMeta;
}) {
  const failedAt = new Date();
  // A video run's job record (externalMeta.videoJob) outlives a failure: a run
  // that timed out waiting can still finish, and video-poll reads it back.
  const prior = await prisma.run.findUnique({ where: { id: opts.runId }, select: { externalMeta: true } });
  let videoJob: unknown;
  try {
    videoJob = prior?.externalMeta ? JSON.parse(prior.externalMeta).videoJob : undefined;
  } catch {
    videoJob = undefined;
  }
  await prisma.run.update({
    where: { id: opts.runId },
    data: {
      status: "failed",
      completedAt: failedAt,
      // Same rule as persistFirstTurn above: no start time means no duration,
      // not a zero-second failure.
      durationMs: opts.startedAt ? failedAt.getTime() - opts.startedAt.getTime() : null,
      // The full text — OpenRouter's line plus every upstream provider message
      // it carried. `errMeta.message` alone is "400 Provider returned error",
      // which is what a restored arena round and the run detail page used to
      // show, and it never said what to fix. externalMeta still holds the
      // untouched structure for anything that wants to parse it.
      errorMessage: formatRunModelError(opts.errMeta),
      externalMeta: JSON.stringify(videoJob ? { ...opts.errMeta, videoJob } : opts.errMeta),
    },
  });
}

// ─── executeRun: one challenge, one model, start to finish ──────────────────
//
// Everything POST /api/runs used to do below its body parsing: resolve the
// challenge and the version, create the run row (so a failure still leaves a
// record of what was attempted), persist the inputs, dispatch to OpenRouter or
// to a local `script/…` CLI, and persist or fail the turn.
//
// It is a plain function rather than route-handler code because there are now
// two callers and there will be more: the route (a browser clicked Run) and
// `scripts/batch-run.ts` (nobody is watching, and there is no dev server). The
// same argument that put persistFirstTurn in this file applies with more force
// here — a second copy of the run lifecycle would drift on the first schema
// change, and the drift would be invisible until a batch of forty runs recorded
// the wrong challenge version.
//
// It returns an outcome rather than throwing, and the outcome carries an HTTP
// status so the route stays a translation layer. Two failure kinds, and the
// difference matters to both callers: `rejected` never reached the model and
// wrote nothing, while `failed` has a Run row already marked failed (which is
// what the Arena's retry and the batch runner's retry pass act on).

export type ExecuteRunInput = {
  challengeId: string;
  model: string;
  /** Output ceiling. Null falls back to the challenge's budget, then the app default. */
  maxTokens?: number | null;
  temperature?: number | null;
  /** The caller's ask; the challenge default and the model's own support still apply. */
  reasoningEffort?: ReasoningEffort | null;
  media?: RunInputMedia;
  /** Groups this run into an Arena round (history, restore, Round Review). */
  arenaSessionId?: string | null;
  /** Pin a specific prompt snapshot. Omit to take whatever is live now. */
  challengeVersionId?: string | null;
  /** devLog tag, so a line in the terminal says which caller produced it. */
  logTag?: string;
  /** Answer on this one endpoint, no fallbacks. Omit for open routing. */
  host?: CompositeHost | null;
  /** Composite only: stop sending questions once the run has cost this much. */
  maxUsdPerRun?: number | null;
};

export type ExecuteRunOutcome =
  | {
      ok: true;
      run: Awaited<ReturnType<typeof persistFirstTurn>>["updatedRun"];
      latestUsage: {
        inputTokens: number;
        outputTokens: number;
        reasoningTokens: number;
        cachedInputTokens: number;
        totalTokens: number;
      };
      /** The model's thinking, when the provider exposed any. */
      latestReasoning: string;
      /** The model's written refusal, when it declined. Empty otherwise. */
      latestRefusal: string;
      /** What the answer was actually given room for. */
      maxTokensUsed: number;
    }
  | {
      ok: false;
      /** "rejected" — nothing was written. "failed" — the run row exists, marked failed. */
      kind: "rejected" | "failed";
      httpStatus: number;
      error: string;
      /** Full failure text: OpenRouter's line plus each upstream message. */
      details: string | null;
      upstreamStatus: number | null;
      /** The provider that actually rejected the call, when it named itself. */
      upstreamProvider: string | null;
      code: string | null;
      runId: string | null;
      /** The model's thinking, when a call that came back still failed (no image). */
      reasoningText?: string;
    };

// ─── prepareRun: everything up to the moment money would be spent ───────────
//
// Resolve the challenge and the version, settle the effort and the token budget,
// create the Run row, persist the inputs. What is left afterwards is exactly one
// thing: make the call.
//
// It is its own function because there are now two ways to make that call, and
// only one of them makes it today. `executeRun` calls the model and waits;
// `prepareRunForBatch` (below) hands the request to the OpenRouter Batch API and
// comes back hours later. Both must produce a run row that is identical in every
// respect a reader can see — same version pinning, same recorded effort, same
// input artifacts — because the promise this whole runner rests on is that a
// round is a round no matter how it was produced. Splitting here is what makes
// that structurally true instead of a thing two copies have to remember.

type PreparedRun = {
  run: { id: string; startedAt: Date | null };
  challenge: { id: string; slug: string; type: string; chainMode: string; maxTurns: number };
  version: { id: string; majorVersion: number; minorVersion: number };
  openingPrompt: string;
  maxTokens: number;
  reasoningEffort: ReasoningEffort | null;
  media: RunInputMedia;
};

type PrepareOutcome =
  | { ok: true; prepared: PreparedRun }
  | { ok: false; outcome: ExecuteRunOutcome };

async function prepareRun(
  input: ExecuteRunInput,
  opts: { status: "running" | "queued"; logTag: string }
): Promise<PrepareOutcome> {
  const { logTag } = opts;
  const { challengeId, model } = input;

  const reject = (httpStatus: number, error: string): PrepareOutcome => ({
    ok: false,
    outcome: {
      ok: false,
      kind: "rejected",
      httpStatus,
      error,
      details: null,
      upstreamStatus: null,
      upstreamProvider: null,
      code: null,
      runId: null,
    },
  });

  const challenge = await prisma.challenge.findUnique({ where: { id: challengeId } });
  if (!challenge) {
    devLog.warn(logTag, "challenge not found", { challengeId });
    return reject(404, "Challenge not found");
  }
  if (challenge.mode === "manual") {
    devLog.warn(logTag, "manual-only challenge rejected", { slug: challenge.slug });
    return reject(400, "This challenge is manual-only. Use POST /api/runs/manual.");
  }

  // Resolve the version to run. A named challengeVersionId runs that historical
  // snapshot's prompt — which is how everything joining a round already in
  // progress answers the same question the round answered. Otherwise: the
  // latest, i.e. the row matching the challenge's current major.minor.
  const version = input.challengeVersionId
    ? await prisma.challengeVersion.findFirst({
        where: { id: input.challengeVersionId, challengeId: challenge.id },
      })
    : await prisma.challengeVersion.findFirst({
        where: {
          challengeId: challenge.id,
          majorVersion: challenge.majorVersion,
          minorVersion: challenge.minorVersion,
        },
      });

  if (!version) {
    devLog.warn(logTag, "challenge version not found", {
      slug: challenge.slug,
      challengeVersionId: input.challengeVersionId,
    });
    return reject(400, "Challenge version not found for this challenge");
  }

  const openingPrompt = version.openingPrompt;
  if (!openingPrompt) {
    devLog.warn(logTag, "challenge version has empty openingPrompt", { slug: challenge.slug });
    return reject(400, "Selected version has no openingPrompt; cannot run via OpenRouter");
  }

  // Settled before the run row exists, so the row can record what this run was
  // attempting even if the call then fails. Comes back null for a model that
  // doesn't take the parameter — and null on the row means, precisely, "no
  // reasoning field was sent". See resolveReasoningEffort.
  const reasoningEffort = await resolveReasoningEffort(
    model,
    input.reasoningEffort ?? null,
    isReasoningEffort(challenge.defaultReasoningEffort)
      ? challenge.defaultReasoningEffort
      : null
  );

  // The challenge's own budget when the caller doesn't name one: the task is
  // what decides how much room an answer needs, and a batch job that needs 32k
  // must not silently get the app default because a script forgot to ask.
  // Resolved per model here rather than at the call, so the batch body and the
  // Run's maxTokensUsed both carry the number that went on the wire.
  const maxTokens = await resolveMaxTokens(
    model,
    input.maxTokens ?? challenge.defaultMaxTokens ?? DEFAULT_MAX_OUTPUT_TOKENS
  );

  const run = await prisma.run.create({
    data: {
      challengeId,
      model,
      status: opts.status,
      // For a queued run this is the SUBMISSION time, not the start of any
      // inference. Recorded because "when did I send this" is the only useful
      // clock on a batch — and deliberately not fed to persistFirstTurn later,
      // which would otherwise report a 9-hour queue wait as the model's
      // response time. See settleRunFromBatch.
      startedAt: new Date(),
      challengeVersionId: version.id,
      reasoningEffort,
      ...(input.arenaSessionId ? { arenaSessionId: input.arenaSessionId } : {}),
    },
  });

  devLog.info(
    logTag,
    opts.status === "queued"
      ? `run ${run.id} created → queueing ${model} for the batch API`
      : `run ${run.id} created → calling ${model}`,
    {
      challenge: challenge.slug,
      type: challenge.type,
      version: `${version.majorVersion}.${version.minorVersion}`,
      promptLength: openingPrompt.length,
    }
  );

  const media = input.media ?? { imageUrls: [], videoUrls: [], audioUrls: [] };
  await persistInputMedia(run.id, media);

  return {
    ok: true,
    prepared: {
      run: { id: run.id, startedAt: run.startedAt },
      challenge: {
        id: challenge.id,
        slug: challenge.slug,
        type: challenge.type,
        chainMode: challenge.chainMode,
        maxTurns: challenge.maxTurns,
      },
      version: {
        id: version.id,
        majorVersion: version.majorVersion,
        minorVersion: version.minorVersion,
      },
      openingPrompt,
      maxTokens,
      reasoningEffort,
      media,
    },
  };
}

export async function executeRun(input: ExecuteRunInput): Promise<ExecuteRunOutcome> {
  const logTag = input.logTag ?? "executeRun";
  const { model } = input;

  const preparation = await prepareRun(input, { status: "running", logTag });
  if (!preparation.ok) return preparation.outcome;
  const { run, challenge, openingPrompt, maxTokens, reasoningEffort, media } =
    preparation.prepared;

  if (challenge.chainMode === "composite") {
    return executeCompositeRun({ prepared: preparation.prepared, input, logTag });
  }

  try {
    // `script/…` ids are served by local CLIs, not OpenRouter — see
    // lib/scriptModels.ts. They return the same RunModelResult shape, so
    // everything below this branch is provider-agnostic.
    let result;
    if (isScriptModel(model)) {
      result = await runScriptModel(model, { prompt: openingPrompt });
    } else if (challenge.type === "video") {
      result = await runVideoForRun({ runId: run.id, model, prompt: openingPrompt, media, logTag });
    } else {
      // Pick modalities from the model's actual outputModalities (cached) so
      // pure-image models like Flux get ["image"] and image+caption models get
      // ["image","text"]. See resolveModalities for the rationale.
      const modalities = await resolveModalities(model, challenge.type);

      result = await runModel({
        model,
        prompt: openingPrompt,
        temperature: input.temperature ?? 0.7,
        maxTokens,
        // Already resolved (and already recorded on the run) above.
        reasoningEffort,
        modalities,
        ...(input.host ? { hostPin: input.host.tag } : {}),
        ...(await resolveInputMedia(media)),
      });
    }

    devLog.info(logTag, `openrouter responded in ${result.durationMs}ms`, {
      run: run.id,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      responseChars: result.response.length,
      images: result.images.length,
    });

    // On disk before any database write: the answer cannot be fetched again.
    // See lib/runSpool.ts; `pnpm run-recover` commits whatever is left here.
    spoolResult({
      runId: run.id,
      model,
      openingPrompt,
      startedAt: run.startedAt,
      // The same values prepareRun wrote to the row (provider is the default).
      runRow: {
        challengeId: challenge.id,
        challengeVersionId: preparation.prepared.version.id,
        arenaSessionId: input.arenaSessionId ?? null,
        reasoningEffort,
        provider: "openrouter",
      },
      result,
    });

    let persisted: Awaited<ReturnType<typeof persistFirstTurn>>;
    try {
      persisted = await persistFirstTurn({
        runId: run.id,
        model,
        openingPrompt,
        startedAt: run.startedAt,
        result,
        logTag,
      });
    } catch (err) {
      markSpoolError(run.id, err);
      devLog.error(logTag, `run ${run.id}: answer kept in data/run-spool, commit failed`, err, { model });
      throw err;
    }
    clearSpool(run.id);
    const { updatedRun, missingImage } = persisted;

    // Already recorded as failed by persistFirstTurn, with the turn kept. Report
    // it as a failure so the Arena shows it and batch-run retries it.
    if (missingImage) {
      devLog.warn(logTag, `run ${run.id} returned no stored image`, { model, missingImage });
      return {
        ok: false,
        kind: "failed",
        httpStatus: 502,
        error: "Run failed",
        details: missingImage,
        upstreamStatus: null,
        upstreamProvider: null,
        code: "no_image",
        runId: run.id,
        reasoningText: result.reasoningText,
      };
    }

    devLog.info(logTag, `run ${run.id} completed in ${updatedRun.durationMs}ms`, {
      reasoningTokens: result.reasoningTokens,
      cachedInputTokens: result.cachedInputTokens,
    });

    return {
      ok: true,
      run: updatedRun,
      latestUsage: {
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        reasoningTokens: result.reasoningTokens,
        cachedInputTokens: result.cachedInputTokens,
        totalTokens: result.totalTokens,
      },
      latestReasoning: result.reasoningText,
      latestRefusal: result.refusalText,
      maxTokensUsed: maxTokens,
    };
  } catch (error) {
    devLog.error(logTag, `run ${run.id} failed`, error, {
      challenge: challenge.slug,
      model,
    });

    const errMeta = summarizeRunModelError(error);
    await markRunFailed({ runId: run.id, startedAt: run.startedAt, errMeta });

    return {
      ok: false,
      kind: "failed",
      httpStatus: 500,
      error: "Run failed",
      details: formatRunModelError(errMeta),
      // Surface the upstream HTTP status / code so the UI can show a friendly,
      // actionable message (429 = overloaded, 404 = no endpoints, etc.).
      upstreamStatus: errMeta.status ?? null,
      upstreamProvider: upstreamProviderName(errMeta),
      code: errMeta.code ?? null,
      runId: run.id,
    };
  }
}

// ─── Composite: every question on its own, every take on its own ────────────
//
// See lib/composite.ts. Questions share no history, so they can go out together,
// and one question failing at the provider must not cost the others. A question
// that exhausts its attempts leaves a gap in the turn numbers and is listed in
// externalMeta, because a transport failure is not a wrong answer. A question the
// model answered with nothing is a Turn with an empty response, and that is one.
//
// One attempt per question (Johanna, 2026-11-09: nothing re-sends on its own).
// A provider error can arrive after the tokens were billed, and the gaps a 429
// leaves are filled deliberately with `pnpm composite-run <plan> --fill`, which
// has its own spend cap.

const COMPOSITE_CONCURRENCY = 4;
const COMPOSITE_ATTEMPTS = 1;

type CompositeJob = { prompt: string; part: number; take: number };

async function compositeAsker(opts: {
  model: string;
  challengeType: string;
  temperature: number;
  maxTokens: number;
  reasoningEffort: ReasoningEffort | null | undefined;
  host: CompositeHost | null | undefined;
}) {
  const { model, challengeType, temperature, maxTokens, reasoningEffort, host } = opts;
  const catalog = await prisma.openRouterModel.findUnique({
    where: { id: model },
    select: { contextLength: true },
  });
  const modalities = isScriptModel(model) ? undefined : await resolveModalities(model, challengeType);
  return (prompt: string) =>
    isScriptModel(model)
      ? runScriptModel(model, { prompt })
      : runModel({
          model,
          prompt,
          temperature,
          maxTokens: fitToContext(maxTokens, host?.contextLength ?? catalog?.contextLength, prompt.length),
          reasoningEffort,
          modalities,
          ...(host ? { hostPin: host.tag } : {}),
        });
}

async function askCompositeQuestions(opts: {
  runId: string;
  jobs: CompositeJob[];
  takes: number;
  maxUsd: number | null | undefined;
  logTag: string;
  ask: (prompt: string) => Promise<RunModelResult>;
}) {
  const { runId, jobs, takes, maxUsd, logTag, ask } = opts;
  const totals = { input: 0, output: 0, reasoning: 0, cached: 0, all: 0, cost: 0, answered: 0 };
  const missing: CompositeMeta["missing"] = [];
  let last: RunModelResult | null = null;
  let lastError: unknown = null;

  // Turns are written as they land so a crash keeps what was paid for. One chain,
  // because SQLite takes one writer at a time.
  let writes: Promise<unknown> = Promise.resolve();
  const persist = (job: CompositeJob, result: RunModelResult) => {
    writes = writes.then(() =>
      prisma.turn.create({
        data: {
          runId,
          turnNumber: compositeTurnNumber(job.part, job.take, takes),
          userMessage: job.prompt,
          response: result.response,
          messages: JSON.stringify([
            { role: "user", content: job.prompt },
            { role: "assistant", content: result.response },
          ]),
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          durationMs: result.durationMs,
          costUsd: result.costUsd,
          openrouterId: result.openrouterId,
          providerName: result.providerName,
          resolvedModel: result.resolvedModel,
          finishReason: result.finishReason,
          rawResponse: JSON.stringify(result.rawResponse),
          startedAt: new Date(Date.now() - (result.durationMs ?? 0)),
          completedAt: new Date(),
        },
      })
    );
    return writes;
  };

  let spendCapHit = false;
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(COMPOSITE_CONCURRENCY, jobs.length) }, async () => {
      for (let i = next++; i < jobs.length; i = next++) {
        const job = jobs[i];
        // A model that runs away on every question would otherwise spend its full
        // token limit sixty times. What is left unsent is listed, never scored.
        if (maxUsd != null && totals.cost >= maxUsd) {
          spendCapHit = true;
          missing.push({ part: job.part + 1, take: job.take + 1, error: COMPOSITE_SPEND_CAP_ERROR });
          continue;
        }
        for (let attempt = 1; attempt <= COMPOSITE_ATTEMPTS; attempt++) {
          try {
            const result = await ask(job.prompt);
            last = result;
            totals.input += result.inputTokens;
            totals.output += result.outputTokens;
            totals.reasoning += result.reasoningTokens;
            totals.cached += result.cachedInputTokens;
            totals.all += result.totalTokens;
            totals.cost += result.costUsd;
            totals.answered += 1;
            await persist(job, result);
            break;
          } catch (error) {
            lastError = error;
            if (attempt === COMPOSITE_ATTEMPTS) {
              const message = formatRunModelError(summarizeRunModelError(error));
              missing.push({ part: job.part + 1, take: job.take + 1, error: message });
              devLog.warn(logTag, `composite question failed`, { run: runId, ...job, prompt: undefined, message });
            } else {
              await new Promise((r) => setTimeout(r, attempt * 5000));
            }
          }
        }
      }
    })
  );
  await writes;
  return { totals, missing, spendCapHit, last: last as RunModelResult | null, lastError };
}

/**
 * Send a composite run's unanswered questions into the same run, with the settings it
 * started with. The run's score is cleared because it no longer covers what was graded.
 */
export async function fillCompositeRun(opts: { runId: string; maxUsd: number; logTag?: string }) {
  const logTag = opts.logTag ?? "composite-fill";
  const run = await prisma.run.findUniqueOrThrow({
    where: { id: opts.runId },
    select: {
      id: true,
      model: true,
      totalInputTokens: true,
      totalOutputTokens: true,
      totalCostUsd: true,
      externalMeta: true,
      challenge: { select: { type: true } },
      challengeVersion: { select: { openingPrompt: true } },
    },
  });
  const meta = parseCompositeMeta(run.externalMeta);
  if (!meta) throw new Error(`Run ${run.id} is not a composite run`);
  const { parts } = parseCompositePrompt(run.challengeVersion?.openingPrompt ?? "");
  const jobs: CompositeJob[] = meta.missing.map((m) => ({
    prompt: parts[m.part - 1],
    part: m.part - 1,
    take: m.take - 1,
  }));

  const ask = await compositeAsker({
    model: run.model,
    challengeType: run.challenge.type,
    temperature: meta.temperature,
    maxTokens: meta.maxTokens,
    reasoningEffort: isReasoningEffort(meta.thinking) ? meta.thinking : null,
    host: meta.host,
  });
  const { totals, missing, spendCapHit } = await askCompositeQuestions({
    runId: run.id,
    jobs,
    takes: meta.takes,
    maxUsd: opts.maxUsd,
    logTag,
    ask,
  });

  const composite: CompositeMeta = {
    ...meta,
    reasoningTokens: meta.reasoningTokens + totals.reasoning,
    missing,
    spendCapHit,
  };
  await prisma.run.update({
    where: { id: run.id },
    data: {
      totalInputTokens: run.totalInputTokens + totals.input,
      totalOutputTokens: run.totalOutputTokens + totals.output,
      totalCostUsd: run.totalCostUsd + totals.cost,
      finalScore: null,
      externalMeta: JSON.stringify({ composite }),
    },
  });
  return { sent: jobs.length, answered: totals.answered, costUsd: totals.cost, missing, spendCapHit };
}

async function executeCompositeRun(opts: {
  prepared: PreparedRun;
  input: ExecuteRunInput;
  logTag: string;
}): Promise<ExecuteRunOutcome> {
  const { prepared, input, logTag } = opts;
  const { run, challenge, openingPrompt, maxTokens, reasoningEffort } = prepared;
  const { model } = input;

  const { parts } = parseCompositePrompt(openingPrompt);
  const takes = compositeTakes(challenge.maxTurns, parts.length);
  const temperature = input.temperature ?? 0.7;

  const jobs = parts.flatMap((prompt, part) =>
    Array.from({ length: takes }, (_, take) => ({ prompt, part, take }))
  );

  const ask = await compositeAsker({
    model,
    challengeType: challenge.type,
    temperature,
    maxTokens,
    reasoningEffort,
    host: input.host,
  });
  const { totals, missing, spendCapHit, last, lastError } = await askCompositeQuestions({
    runId: run.id,
    jobs,
    takes,
    maxUsd: input.maxUsdPerRun,
    logTag,
    ask,
  });

  const composite: CompositeMeta = {
    temperature,
    takes,
    parts: parts.length,
    maxTokens,
    host: input.host ?? null,
    thinking: reasoningEffort ?? "default",
    reasoningTokens: totals.reasoning,
    missing,
    spendCapHit,
  };
  const meta = { composite };

  if (totals.answered === 0) {
    const errMeta = summarizeRunModelError(lastError);
    await markRunFailed({ runId: run.id, startedAt: run.startedAt, errMeta });
    await prisma.run.update({ where: { id: run.id }, data: { externalMeta: JSON.stringify(meta) } });
    return {
      ok: false,
      kind: "failed",
      httpStatus: 500,
      error: "Run failed",
      details: formatRunModelError(errMeta),
      upstreamStatus: errMeta.status ?? null,
      upstreamProvider: upstreamProviderName(errMeta),
      code: errMeta.code ?? null,
      runId: run.id,
    };
  }

  const finished = last;
  const completedAt = new Date();
  const updatedRun = await prisma.run.update({
    where: { id: run.id },
    data: {
      status: "completed",
      completedAt,
      durationMs: run.startedAt ? completedAt.getTime() - run.startedAt.getTime() : null,
      totalInputTokens: totals.input,
      totalOutputTokens: totals.output,
      totalCostUsd: totals.cost,
      openrouterId: finished?.openrouterId,
      providerName: finished?.providerName,
      resolvedModel: finished?.resolvedModel,
      finishReason: finished?.finishReason,
      externalMeta: JSON.stringify(meta),
    },
    include: RUN_INCLUDE,
  });

  return {
    ok: true,
    run: updatedRun,
    latestUsage: {
      inputTokens: totals.input,
      outputTokens: totals.output,
      reasoningTokens: totals.reasoning,
      cachedInputTokens: totals.cached,
      totalTokens: totals.all,
    },
    latestReasoning: "",
    latestRefusal: finished?.refusalText ?? "",
    maxTokensUsed: maxTokens,
  };
}

// ─── Video: submit, record the job, wait ────────────────────────────────────
//
// Every clip is made at VIDEO_DEFAULTS, adjusted only where the model's own
// limits force it (resolveVideoSettings). A model that cannot make the clip
// length fails here, before any money moves, with the reason on the column.
//
// The job id goes onto the Run (externalId) the moment it exists, together with
// the request, so a run whose process died mid-wait is still collectable:
// `pnpm video-poll` finds runs with a `gen-vid-…` externalId and no turn.

export const VIDEO_JOB_PREFIX = "gen-vid-";

async function runVideoForRun(opts: {
  runId: string;
  model: string;
  prompt: string;
  media: RunInputMedia;
  logTag: string;
}): Promise<RunModelResult> {
  const spec = await getVideoModelSpec(opts.model);
  const resolved = resolveVideoSettings(spec);
  if (!resolved.ok) throw new Error(resolved.reason);
  const first = opts.media.imageUrls[0];
  let jobId: string | null = null;
  try {
    return await runVideoModel({
    model: opts.model,
    prompt: opts.prompt,
    settingsRequest: resolved.request,
    firstFrame: first ? { source: first, mimeType: null } : null,
    onSubmitted: async (job) => {
      jobId = job.id;
      devLog.info(opts.logTag, `video job ${job.id} submitted`, { run: opts.runId, model: opts.model });
      await prisma.run.update({
        where: { id: opts.runId },
        data: {
          externalId: job.id,
          externalMeta: JSON.stringify({
            videoJob: { id: job.id, request: job.request, settings: resolved.settings, submittedAt: new Date().toISOString() },
          }),
        },
      });
    },
    });
  } catch (err) {
    // A failed job can still have been billed (moderation rejects a finished
    // clip); record what was charged before the caller marks the run failed.
    if (jobId) await recordVideoJobBilling(opts.runId, jobId);
    throw err;
  }
}

/** Write OpenRouter's billed cost and finish reason for a video job onto its run. */
export async function recordVideoJobBilling(runId: string, jobId: string): Promise<void> {
  const billing = await videoJobBilling(jobId);
  if (billing.costUsd == null && !billing.finishReason) return;
  await prisma.run.update({
    where: { id: runId },
    data: {
      ...(billing.costUsd != null ? { totalCostUsd: billing.costUsd } : {}),
      ...(billing.finishReason ? { finishReason: billing.finishReason } : {}),
    },
  });
}

// ─── The batch path: queue a run now, settle it hours later ─────────────────
//
// Same lifecycle as executeRun, cut in half at the point where the call happens.
// `prepareRunForBatch` does everything up to and including the run row and hands
// back the request body; `settleRunFromBatch` takes the result that eventually
// comes back and finishes the run through the very same persistFirstTurn /
// markRunFailed the synchronous path uses.
//
// Nothing in between needs a record of its own. Each request is submitted with
// `custom_id` set to the run's id, so the batch's results address their rows
// directly, and "what is still outstanding" is a query — `status: "queued"` —
// rather than a table someone has to keep in sync with reality.

export type PrepareBatchRunOutcome =
  | {
      ok: true;
      runId: string;
      /** Ready to drop into a batch submission's `requests` array. */
      request: BatchRequestItem;
      maxTokens: number;
      reasoningEffort: ReasoningEffort | null;
      /** Prompt length in characters, for the caller's cost estimate. */
      promptChars: number;
    }
  | { ok: false; outcome: ExecuteRunOutcome };

export async function prepareRunForBatch(
  input: ExecuteRunInput
): Promise<PrepareBatchRunOutcome> {
  const logTag = input.logTag ?? "batch-api";

  // One Batch API request carries one prompt, and a composite run is many.
  const target = await prisma.challenge.findUnique({
    where: { id: input.challengeId },
    select: { chainMode: true },
  });
  if (target?.chainMode === "composite") {
    return {
      ok: false,
      outcome: {
        ok: false,
        kind: "rejected",
        httpStatus: 400,
        error: "Not batchable: a composite challenge sends each question separately",
        details: null,
        upstreamStatus: null,
        upstreamProvider: null,
        code: null,
        runId: null,
      },
    };
  }

  // Refuse before the row exists. The Batch API validates asynchronously, so a
  // request it will not accept is not rejected at submission — it comes back
  // hours later as a failed batch, which is the worst possible time to find out.
  const modalities = await resolveModalities(input.model, "text");
  const eligible = assertBatchable({
    challengeType: "text",
    mediaCount: countInputMedia(input.media ?? { imageUrls: [], videoUrls: [], audioUrls: [] }),
    modalities,
  });
  if (!eligible.ok) {
    return {
      ok: false,
      outcome: {
        ok: false,
        kind: "rejected",
        httpStatus: 400,
        error: `Not batchable: ${eligible.reason}`,
        details: null,
        upstreamStatus: null,
        upstreamProvider: null,
        code: null,
        runId: null,
      },
    };
  }

  const preparation = await prepareRun(input, { status: "queued", logTag });
  if (!preparation.ok) return { ok: false, outcome: preparation.outcome };
  const { run, openingPrompt, maxTokens, reasoningEffort } = preparation.prepared;

  return {
    ok: true,
    runId: run.id,
    request: {
      custom_id: run.id,
      body: {
        messages: [{ role: "user", content: openingPrompt }],
        max_tokens: maxTokens,
        temperature: input.temperature ?? 0.7,
        // Omitted entirely when unset, exactly as runModel does it: an absent
        // `reasoning` field and an empty one are different requests, and only
        // the absent one means "your default".
        ...(reasoningEffort ? { reasoning: { effort: reasoningEffort } } : {}),
      },
    },
    maxTokens,
    reasoningEffort,
    promptChars: openingPrompt.length,
  };
}

/** Attach a submitted batch's id to the runs it carries. */
export async function markRunsQueued(runIds: string[], batchId: string): Promise<void> {
  await prisma.run.updateMany({
    where: { id: { in: runIds } },
    data: { batchId },
  });
}

export type SettleOutcome =
  | { ok: true; runId: string; model: string; costUsd: number; responseChars: number }
  | { ok: false; runId: string; model: string; error: string };

/**
 * Finish one queued run from its batch result.
 *
 * Idempotent by design: a run that is no longer `queued` is left alone and
 * reported as already settled. The poller is expected to be run repeatedly and
 * carelessly — that is the whole point of it being a separate command — and a
 * second sweep over a batch that was already collected must not write a second
 * turn onto rows that have one.
 */
export async function settleRunFromBatch(opts: {
  runId: string;
  item: BatchResultItem;
  /**
   * Used when the result carries no `usage.cost` of its own. Takes the token
   * counts the result reported, so the recorded cost describes what the call
   * actually spent rather than the ceiling it was allowed.
   */
  fallbackCost: (tokens: { inputTokens: number; outputTokens: number }) => number;
  logTag?: string;
}): Promise<SettleOutcome | null> {
  const logTag = opts.logTag ?? "batch-poll";

  const run = await prisma.run.findUnique({
    where: { id: opts.runId },
    select: {
      id: true,
      model: true,
      status: true,
      challengeVersion: { select: { openingPrompt: true } },
    },
  });
  if (!run) {
    devLog.warn(logTag, "batch result names a run that no longer exists", { runId: opts.runId });
    return null;
  }
  if (run.status !== "queued") return null;

  if (opts.item.error || !opts.item.response) {
    const message = describeResultError(opts.item);
    // startedAt null: durationMs on a batched failure would be the queue wait,
    // which says nothing about the model. See below.
    await markRunFailed({
      runId: run.id,
      startedAt: null,
      errMeta: { message },
    });
    devLog.warn(logTag, `run ${run.id} failed in the batch`, { model: run.model, message });
    return { ok: false, runId: run.id, model: run.model, error: message };
  }

  const result = resultToRunModelResult(opts.item, { fallbackCost: opts.fallbackCost });

  const { updatedRun, missingImage } = await persistFirstTurn({
    runId: run.id,
    model: run.model,
    openingPrompt: run.challengeVersion?.openingPrompt ?? "",
    // Deliberately null rather than the row's submission time. persistFirstTurn
    // derives durationMs from this, and for a batched run the interval between
    // submission and collection is how long OpenRouter's queue was — not how
    // long the model took. Reporting nine hours next to another column's nine
    // seconds would invite exactly the wrong comparison, so a batched run
    // reports no duration at all, which is the only true thing available.
    startedAt: null,
    result,
    logTag,
  });

  if (missingImage) {
    return { ok: false, runId: run.id, model: run.model, error: missingImage };
  }

  devLog.info(logTag, `run ${run.id} settled from batch`, {
    model: run.model,
    responseChars: result.response.length,
    costUsd: updatedRun.totalCostUsd,
  });

  return {
    ok: true,
    runId: run.id,
    model: run.model,
    costUsd: updatedRun.totalCostUsd,
    responseChars: result.response.length,
  };
}
