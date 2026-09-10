import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  runModel,
  resolveModalities,
  summarizeRunModelError,
  formatRunModelError,
  DEFAULT_MAX_OUTPUT_TOKENS,
  type ChatMessage,
  type RunModelResult,
} from "@/lib/openrouter";
import { isReasoningEffort } from "@/lib/reasoningEffort";
import { storeGeneratedImage } from "@/lib/s3";
import { isScriptModel, runScriptModel } from "@/lib/scriptModels";
import { devLog } from "@/lib/devLog";
import { persistHtmlArtifacts } from "@/lib/htmlArtifact";
import { adminGate } from "@/lib/adminGuard";

type Params = { params: Promise<{ id: string }> };

// Ceiling on one batch regardless of how much sample budget is left: a fan-out
// this wide already saturates the provider, and a typo in the batch field
// shouldn't be able to fire off dozens of paid image generations at once.
const MAX_BATCH = 12;

// Batches are fired in parallel, so two overlapping requests for the same run
// would hand out the same turn numbers. Single dev process, so a module-level
// set is enough to make the second one bounce.
const inFlight = new Set<string>();

// POST /api/runs/:id/resubmit — fire the original opening prompt again with NO
// shared history. Only valid for chainMode = "sampler" challenges: the point of
// a sampler is to observe distribution / bias across independent generations of
// the same prompt, so each turn must be a clean submission.
//
// `count` (default 1) runs a batch of samples concurrently, the way the Arena
// fans a frame out across models. The batch is deliberately bounded rather than
// running the challenge's whole sample budget: the caller confirms each further
// batch, so a bad prompt costs one batch instead of twenty generations.
export async function POST(req: NextRequest, { params }: Params) {
  const denied = adminGate();
  if (denied) return denied;

  const { id } = await params;
  const { temperature, maxTokens, count } = await req.json().catch(() => ({}));

  const run = await prisma.run.findUnique({
    where: { id },
    include: {
      challenge: true,
      turns: { orderBy: { turnNumber: "asc" }, take: 1 },
    },
  });

  if (!run) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

  if (run.challenge.chainMode !== "sampler") {
    return NextResponse.json(
      {
        error:
          "Resubmit is only allowed on sampler challenges. Use /refine for chat-mode follow-ups.",
      },
      { status: 400 }
    );
  }

  const currentTurnCount = await prisma.turn.count({ where: { runId: id } });
  const remaining = run.challenge.maxTurns - currentTurnCount;

  if (remaining <= 0) {
    return NextResponse.json(
      { error: `Max samples (${run.challenge.maxTurns}) reached` },
      { status: 400 }
    );
  }

  const requested = Number.isFinite(Number(count)) ? Math.floor(Number(count)) : 1;
  const batchSize = Math.max(1, Math.min(requested || 1, remaining, MAX_BATCH));

  // Source of truth for the prompt: turn 1's userMessage. That's the exact text
  // the model was prompted with when the run started (including the right
  // ChallengeVersion snapshot), which is what we want to resubmit verbatim.
  const firstTurn = run.turns[0];
  const openingPrompt = firstTurn?.userMessage ?? run.challenge.openingPrompt;
  if (!openingPrompt) {
    return NextResponse.json(
      { error: "Cannot resubmit: no original opening prompt found on this run" },
      { status: 400 }
    );
  }

  if (inFlight.has(id)) {
    return NextResponse.json(
      { error: "A sample batch is already running for this run" },
      { status: 409 }
    );
  }
  inFlight.add(id);

  try {
    // `script/…` ids are served by local CLIs, not OpenRouter — same branch as
    // POST /api/runs. Without it, sampling more on a script-backed image model
    // would 404 against OpenRouter's catalog.
    const isScript = isScriptModel(run.model);
    const modalities = isScript
      ? undefined
      : await resolveModalities(run.model, run.challenge.type);

    const fireOne = () =>
      isScript
        ? runScriptModel(run.model, { prompt: openingPrompt })
        : runModel({
            model: run.model,
            prompt: openingPrompt,
            temperature: temperature ?? 0.7,
            // Same fallback chain as POST /api/runs: caller → challenge → app.
            maxTokens:
              maxTokens ?? run.challenge.defaultMaxTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
            // The run's own recorded effort. A sampler exists to show the spread
            // across independent generations of one setup, so every sample has
            // to be drawn at the same effort as the first — a batch thinking
            // harder than the samples beside it would read as model variance.
            reasoningEffort: isReasoningEffort(run.reasoningEffort)
              ? run.reasoningEffort
              : null,
            modalities,
          });

    devLog.info(
      "runs.resubmit",
      `run ${id} → batch of ${batchSize} on ${run.model} (samples ${currentTurnCount + 1}–${currentTurnCount + batchSize})`,
      { promptLength: openingPrompt.length, remaining }
    );

    // All samples of a batch go out at once — they share no history, so there's
    // nothing to serialize on. Settled (not `all`) so one provider hiccup still
    // lets the rest of the batch land.
    const settled = await Promise.allSettled(
      Array.from({ length: batchSize }, () => fireOne())
    );

    const created: { id: string; turnNumber: number }[] = [];
    const failures: string[] = [];
    let inputTokens = 0;
    let outputTokens = 0;
    let costUsd = 0;
    let durationMs = 0;
    let lastResult: RunModelResult | null = null;
    let turnNumber = currentTurnCount;

    // Writes stay sequential: SQLite takes one writer at a time, and numbering
    // the turns here (rather than up front) keeps them contiguous when part of
    // the batch failed.
    for (const outcome of settled) {
      if (outcome.status === "rejected") {
        const errMeta = summarizeRunModelError(outcome.reason);
        devLog.error("runs.resubmit", `sample failed`, outcome.reason, { run: id });
        failures.push(errMeta.message);
        continue;
      }

      const result = outcome.value;
      lastResult = result;
      turnNumber += 1;

      // Sampler messages capture ONLY this resubmission's exchange — no prior
      // turns' history, because the model never saw it.
      const messagesAfterTurn: ChatMessage[] = [
        { role: "user", content: openingPrompt },
        { role: "assistant", content: result.response },
      ];

      const turn = await prisma.turn.create({
        data: {
          runId: id,
          turnNumber,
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
          // `?? 0`: these routes only ever hold a synchronous result, which always
        // carries a measured duration. The null case belongs to batched results,
        // which never reach here.
          startedAt: new Date(Date.now() - (result.durationMs ?? 0)),
          completedAt: new Date(),
        },
      });

      for (let i = 0; i < result.images.length; i++) {
        try {
          const stored = await storeGeneratedImage(
            result.images[i].source,
            `runs/${id}`,
            `image-${turn.turnNumber}-${i + 1}`
          );
          await prisma.artifact.create({
            data: {
              runId: id,
              turnId: turn.id,
              type: "image",
              url: stored.publicUrl,
              mimeType: stored.mimeType,
              sizeBytes: stored.sizeBytes,
              label: `${run.model} — sample ${turn.turnNumber} image ${i + 1}`,
            },
          });
        } catch (err) {
          devLog.error("runs.resubmit", `image ${i + 1} upload failed`, err, { run: id });
          await prisma.artifact.create({
            data: {
              runId: id,
              turnId: turn.id,
              type: "text",
              label: "Image upload failed",
              content:
                err instanceof Error ? err.message : "Unknown error uploading generated image",
            },
          });
        }
      }

      // Page extraction, as on every other turn path (lib/runExecution.ts). A
      // sampler run over a code challenge is N attempts at the same page — the
      // gallery of them is the result.
      await persistHtmlArtifacts({
        runId: id,
        turnId: turn.id,
        turnNumber: turn.turnNumber,
        model: run.model,
        response: result.response,
        logTag: "runs.resubmit",
      });

      created.push({ id: turn.id, turnNumber: turn.turnNumber });
      inputTokens += result.inputTokens;
      outputTokens += result.outputTokens;
      costUsd += result.costUsd;
      // Wall clock for a parallel batch is the slowest sample, not the sum.
      durationMs = Math.max(durationMs, result.durationMs ?? 0);
    }

    // Sampler runs: a single sample failure shouldn't mark the whole run as
    // failed — earlier samples are still meaningful. Only a fully empty batch
    // is reported as an error, and even then run.status is left alone.
    if (created.length === 0) {
      return NextResponse.json(
        {
          error: "Resubmit failed",
          details: failures[0] ?? "No samples were generated",
          failures,
        },
        { status: 500 }
      );
    }

    await prisma.run.update({
      where: { id },
      data: {
        totalInputTokens: { increment: inputTokens },
        totalOutputTokens: { increment: outputTokens },
        totalCostUsd: { increment: costUsd },
        durationMs: { increment: durationMs },
        openrouterId: lastResult?.openrouterId,
        providerName: lastResult?.providerName,
        resolvedModel: lastResult?.resolvedModel,
        finishReason: lastResult?.finishReason,
      },
    });

    devLog.info(
      "runs.resubmit",
      `run ${id} batch done: ${created.length}/${batchSize} samples persisted`,
      { failed: failures.length, costUsd }
    );

    return NextResponse.json(
      {
        requested: batchSize,
        created: created.length,
        turns: created,
        failures,
        samplesUsed: currentTurnCount + created.length,
        maxSamples: run.challenge.maxTurns,
      },
      { status: 201 }
    );
  } catch (error) {
    devLog.error("runs.resubmit", `run ${id} resubmit failed`, error, { model: run.model });
    const errMeta = summarizeRunModelError(error);

    return NextResponse.json(
      { error: "Resubmit failed", details: formatRunModelError(errMeta) },
      { status: 500 }
    );
  } finally {
    inFlight.delete(id);
  }
}
