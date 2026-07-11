import { prisma } from "@/lib/db";
import { storeGeneratedImage } from "@/lib/s3";
import { devLog } from "@/lib/devLog";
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
