import { prisma } from "@/lib/db";
import { storeGeneratedImage } from "@/lib/s3";
import { devLog } from "@/lib/devLog";
import { persistHtmlArtifacts } from "@/lib/htmlArtifact";
import { inlineAudioFromUrls } from "@/lib/mediaInput";
import type { RunModelResult, RunModelErrorMeta } from "@/lib/openrouter";

// Shared persistence for "the first turn of an OpenRouter run finished".
// Used by POST /api/runs (blocking) and POST /api/runs/stream (SSE) so the two
// paths can never drift: turn row, output-image artifacts, aggregated run
// metrics, and the include shape the Arena depends on all live here.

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
  for (let i = 0; i < result.images.length; i++) {
    try {
      const stored = await storeGeneratedImage(
        result.images[i].source,
        `runs/${runId}`,
        `image-${turn.turnNumber}-${i + 1}`
      );
      devLog.info(logTag, `image ${i + 1} uploaded → ${stored.key}`, {
        run: runId,
        sizeBytes: stored.sizeBytes,
      });
      await prisma.artifact.create({
        data: {
          runId,
          turnId: turn.id,
          type: "image",
          url: stored.publicUrl,
          mimeType: stored.mimeType,
          sizeBytes: stored.sizeBytes,
          label: `${model} — image ${i + 1}`,
        },
      });
    } catch (err) {
      // Don't fail the whole run on upload error; record as a text artifact instead.
      devLog.error(logTag, `image ${i + 1} upload failed`, err, { run: runId });
      await prisma.artifact.create({
        data: {
          runId,
          turnId: turn.id,
          type: "text",
          label: "Image upload failed",
          content:
            err instanceof Error ? err.message : "Unknown error uploading generated image",
        },
      });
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
      status: "completed",
      completedAt,
      durationMs: completedAt.getTime() - (startedAt?.getTime() ?? completedAt.getTime()),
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

  return { turn, updatedRun };
}

export async function markRunFailed(opts: {
  runId: string;
  startedAt: Date | null;
  errMeta: RunModelErrorMeta;
}) {
  const failedAt = new Date();
  await prisma.run.update({
    where: { id: opts.runId },
    data: {
      status: "failed",
      completedAt: failedAt,
      durationMs: failedAt.getTime() - (opts.startedAt?.getTime() ?? failedAt.getTime()),
      errorMessage: opts.errMeta.message,
      externalMeta: JSON.stringify(opts.errMeta),
    },
  });
}
