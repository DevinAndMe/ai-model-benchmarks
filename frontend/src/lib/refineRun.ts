import { prisma } from "@/lib/db";
import {
  runModel,
  resolveModalities,
  summarizeRunModelError,
  formatRunModelError,
  DEFAULT_MAX_OUTPUT_TOKENS,
  type ChatMessage,
} from "@/lib/openrouter";
import { isReasoningEffort } from "@/lib/reasoningEffort";
import { storeGeneratedImage } from "@/lib/s3";
import { devLog } from "@/lib/devLog";
import { persistHtmlArtifacts } from "@/lib/htmlArtifact";

// The next turn of a chat-mode run: one more user message, sent with the whole
// conversation so far.
//
// It lives here rather than in POST /api/runs/:id/refine for the reason
// executeRun lives in runExecution.ts: there are two callers. The route (a
// person typed a follow-up) and `scripts/send-followups.ts` (a challenge's
// scripted follow-ups, sent to every column of a round, no dev server). Two
// copies would drift on the first change, and the drift would show up as a
// round where the scripted turn was sent with different history or budget than
// the hand-typed one.

export type RefineOutcome =
  | { ok: true; turn: Awaited<ReturnType<typeof prisma.turn.create>> }
  | {
      ok: false;
      /** "rejected": nothing sent, nothing written. "failed": the run is now marked failed. */
      kind: "rejected" | "failed";
      httpStatus: number;
      error: string;
      details: string | null;
    };

export async function refineRun(opts: {
  runId: string;
  prompt: string;
  temperature?: number | null;
  maxTokens?: number | null;
  logTag?: string;
}): Promise<RefineOutcome> {
  const logTag = opts.logTag ?? "runs.refine";
  const id = opts.runId;
  const reject = (httpStatus: number, error: string): RefineOutcome => ({
    ok: false,
    kind: "rejected",
    httpStatus,
    error,
    details: null,
  });

  if (!opts.prompt.trim()) return reject(400, "refinementPrompt is required");

  const run = await prisma.run.findUnique({
    where: { id },
    include: {
      challenge: true,
      turns: { orderBy: { turnNumber: "desc" }, take: 1 },
    },
  });

  if (!run) return reject(404, "Run not found");
  if (run.challenge.chainMode === "single") {
    return reject(400, "Refine is not allowed on single-shot challenges.");
  }
  if (run.challenge.chainMode === "sampler") {
    return reject(400, "Sampler challenges do not chat — use /api/runs/:id/resubmit instead.");
  }
  if (run.challenge.chainMode === "composite") {
    return reject(400, "Composite challenges do not chat: each question has a fresh context.");
  }

  const currentTurnCount = await prisma.turn.count({ where: { runId: id } });
  if (currentTurnCount >= run.challenge.maxTurns) {
    return reject(400, `Max turns (${run.challenge.maxTurns}) reached`);
  }

  const lastTurn = run.turns[0];
  if (!lastTurn) return reject(400, "Cannot refine a run with no prior turns");

  // Reconstruct history from the last turn's messages. Fall back to synthesizing
  // from userMessage/response for legacy rows that pre-date the messages column.
  let history: ChatMessage[];
  if (lastTurn.messages) {
    try {
      history = JSON.parse(lastTurn.messages) as ChatMessage[];
    } catch {
      history = [
        { role: "user", content: lastTurn.userMessage },
        { role: "assistant", content: lastTurn.response },
      ];
    }
  } else {
    history = [
      { role: "user", content: lastTurn.userMessage },
      { role: "assistant", content: lastTurn.response },
    ];
  }

  const nextUserMessage: ChatMessage = { role: "user", content: opts.prompt };
  const messagesToSend: ChatMessage[] = [...history, nextUserMessage];

  try {
    const modalities = await resolveModalities(run.model, run.challenge.type);

    devLog.info(logTag, `run ${id} → calling ${run.model} (turn ${currentTurnCount + 1})`, {
      historyTurns: history.length / 2,
      promptLength: opts.prompt.length,
    });

    const result = await runModel({
      model: run.model,
      messages: messagesToSend,
      temperature: opts.temperature ?? 0.7,
      // Same fallback chain as POST /api/runs: caller → challenge → app default.
      maxTokens: opts.maxTokens ?? run.challenge.defaultMaxTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
      // The run's own recorded effort, not a fresh resolve and not a caller
      // override: turn 3 of a conversation must be thinking as hard as turn 1,
      // or the run stops being one comparable thing. Null (every run made
      // before the column existed) sends no field, exactly as those runs did.
      reasoningEffort: isReasoningEffort(run.reasoningEffort) ? run.reasoningEffort : null,
      modalities,
    });

    devLog.info(logTag, `openrouter responded in ${result.durationMs}ms`, {
      run: id,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      images: result.images.length,
    });

    const messagesAfterTurn: ChatMessage[] = [
      ...messagesToSend,
      { role: "assistant", content: result.response },
    ];

    const turn = await prisma.turn.create({
      data: {
        runId: id,
        turnNumber: currentTurnCount + 1,
        userMessage: opts.prompt,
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
        // `?? 0`: these paths only ever hold a synchronous result, which always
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
            label: `${run.model} — image ${i + 1}`,
          },
        });
      } catch (err) {
        devLog.error(logTag, `image ${i + 1} upload failed`, err, { run: id });
        await prisma.artifact.create({
          data: {
            runId: id,
            turnId: turn.id,
            type: "text",
            label: "Image upload failed",
            content: err instanceof Error ? err.message : "Unknown error uploading generated image",
          },
        });
      }
    }

    // Same page extraction as the first turn (lib/runExecution.ts). Matters most
    // here: a chat-mode code challenge returns a fresh full file every turn, and
    // the point of the exercise is comparing turn 3's page against turn 1's.
    await persistHtmlArtifacts({
      runId: id,
      turnId: turn.id,
      turnNumber: turn.turnNumber,
      model: run.model,
      response: result.response,
      logTag,
    });

    await prisma.run.update({
      where: { id },
      data: {
        // A successful turn makes the run healthy again: a run that failed on a
        // previous refinement (status "failed") must not stay excluded from
        // leaderboards once a later refine succeeds.
        status: "completed",
        errorMessage: null,
        completedAt: new Date(),
        totalInputTokens: { increment: result.inputTokens },
        totalOutputTokens: { increment: result.outputTokens },
        totalCostUsd: { increment: result.costUsd },
        durationMs: { increment: result.durationMs ?? 0 },
        // Refresh provenance to reflect the latest completion in the run.
        openrouterId: result.openrouterId,
        providerName: result.providerName,
        resolvedModel: result.resolvedModel,
        finishReason: result.finishReason,
      },
    });

    return { ok: true, turn };
  } catch (error) {
    devLog.error(logTag, `run ${id} refinement failed`, error, { model: run.model });

    // A refinement failure marks the entire run as failed — the prior turns'
    // data is preserved on their Turn rows; only the run-level status changes.
    const errMeta = summarizeRunModelError(error);
    await prisma.run.update({
      where: { id },
      data: {
        status: "failed",
        completedAt: new Date(),
        errorMessage: formatRunModelError(errMeta),
        externalMeta: JSON.stringify(errMeta),
      },
    });

    return {
      ok: false,
      kind: "failed",
      httpStatus: 500,
      error: "Refinement failed",
      details: formatRunModelError(errMeta),
    };
  }
}
