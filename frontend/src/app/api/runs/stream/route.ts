import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  runModel,
  runModelStream,
  resolveModalities,
  resolveReasoningEffort,
  summarizeRunModelError,
  formatRunModelError,
  upstreamProviderName,
  DEFAULT_MAX_OUTPUT_TOKENS,
} from "@/lib/openrouter";
import { parseReasoningEffort, isReasoningEffort } from "@/lib/reasoningEffort";
import { isScriptModel, runScriptModel } from "@/lib/scriptModels";
import {
  persistFirstTurn,
  markRunFailed,
  readInputMedia,
  persistInputMedia,
  resolveInputMedia,
} from "@/lib/runExecution";
import { devLog } from "@/lib/devLog";
import { adminGate } from "@/lib/adminGuard";
import { readJson, badRequest } from "@/lib/apiErrors";

export const dynamic = "force-dynamic";

// POST /api/runs/stream — the streaming twin of POST /api/runs, for the
// Arena's "token streaming" flag. Same request body; instead of one JSON
// response it emits Server-Sent Events:
//
//   data: {"type":"start","runId":"…"}
//   data: {"type":"delta","text":"…"}            (repeated)
//   data: {"type":"done","run":{…},"latestUsage":{…}}
//   data: {"type":"error","error":"…","details":"…","upstreamStatus":429,"upstreamProvider":"Google"}
//
// Persistence is identical to /api/runs (shared via src/lib/runExecution.ts):
// the run/turn/artifacts are stored even if the client disconnects mid-stream.
// Image/audio output challenges don't token-stream — those fall back to the
// blocking runModel internally and just emit start→done.
//
// Admin-gated and stripped from the public deploy (EXCLUDE_PATTERNS).
export async function POST(req: NextRequest) {
  const denied = adminGate();
  if (denied) return denied;

  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");
  const { challengeId, model, temperature, maxTokens, challengeVersionId } = body;
  if (typeof challengeId !== "string" || !challengeId) {
    return badRequest("challengeId is required");
  }
  if (typeof model !== "string" || !model) {
    return badRequest("model is required");
  }

  // Same contract as POST /api/runs — see there for why a bad value is a 400.
  const effort = parseReasoningEffort(body.reasoningEffort);
  if ("error" in effort) return badRequest(`reasoningEffort ${effort.error}`);

  const inputMedia = readInputMedia(body);

  const arenaSessionId: string | null =
    typeof body.arenaSessionId === "string" && body.arenaSessionId.length <= 64
      ? body.arenaSessionId
      : null;

  const challenge = await prisma.challenge.findUnique({ where: { id: challengeId } });
  if (!challenge) {
    return NextResponse.json({ error: "Challenge not found" }, { status: 404 });
  }
  if (challenge.mode === "manual") {
    return NextResponse.json(
      { error: "This challenge is manual-only. Use POST /api/runs/manual." },
      { status: 400 }
    );
  }
  // A composite run is many separate calls, so there is no single answer to
  // stream. pnpm batch-run and POST /api/runs both go through executeRun.
  if (challenge.chainMode === "composite") {
    return NextResponse.json(
      { error: "Composite challenges do not stream. Run them with pnpm batch-run." },
      { status: 400 }
    );
  }

  const version = challengeVersionId
    ? await prisma.challengeVersion.findFirst({
        where: { id: challengeVersionId, challengeId: challenge.id },
      })
    : await prisma.challengeVersion.findFirst({
        where: {
          challengeId: challenge.id,
          majorVersion: challenge.majorVersion,
          minorVersion: challenge.minorVersion,
        },
      });
  if (!version || !version.openingPrompt) {
    return NextResponse.json(
      { error: "Challenge version not found or has no openingPrompt" },
      { status: 400 }
    );
  }
  const openingPrompt = version.openingPrompt;

  // Resolved before the row exists so a failed run still records what it was
  // attempting; null means no `reasoning` field went out. See POST /api/runs.
  const reasoningEffort = await resolveReasoningEffort(
    model,
    effort.value,
    isReasoningEffort(challenge.defaultReasoningEffort)
      ? challenge.defaultReasoningEffort
      : null
  );

  // Everything is validated — create the run row, then stream.
  const run = await prisma.run.create({
    data: {
      challengeId,
      model,
      status: "running",
      startedAt: new Date(),
      challengeVersionId: version.id,
      reasoningEffort,
      ...(arenaSessionId ? { arenaSessionId } : {}),
    },
  });

  await persistInputMedia(run.id, inputMedia);

  devLog.info("runs.stream", `run ${run.id} created → streaming ${model}`, {
    challenge: challenge.slug,
    version: `${version.majorVersion}.${version.minorVersion}`,
  });

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      // The client going away must not abort persistence — every enqueue is
      // best-effort; the model call and DB writes always run to completion.
      const send = (event: Record<string, unknown>) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          closed = true;
        }
      };

      send({ type: "start", runId: run.id });

      try {
        const modalities = await resolveModalities(model, challenge.type);

        // Three paths, same RunModelResult out:
        //   - `script/…` ids run a local CLI (lib/scriptModels.ts). Media only,
        //     nothing to stream — emit start→done like the blocking case.
        //   - image/tts via OpenRouter: media doesn't arrive as token deltas.
        //   - everything else streams.
        // The SSE protocol is identical for all three.
        let result;
        if (isScriptModel(model)) {
          result = await runScriptModel(model, { prompt: openingPrompt });
        } else {
          // Resolved once for whichever OpenRouter path runs below: attached
          // audio costs a fetch + base64 encode, and doing it per branch would
          // mean doing it twice. A failure here throws before the model is
          // called and lands in the catch as a normal run error.
          const attached = await resolveInputMedia(inputMedia);
          const call = {
            model,
            prompt: openingPrompt,
            temperature: temperature ?? 0.7,
            // Same fallback chain as POST /api/runs: caller → challenge → app.
            maxTokens: maxTokens ?? challenge.defaultMaxTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
            // Already resolved (and already recorded on the run) above.
            reasoningEffort,
            ...attached,
          };
          result =
            modalities && modalities.length
              ? await runModel({ ...call, modalities })
              : await runModelStream(call, (text) => send({ type: "delta", text }));
        }

        const { updatedRun, missingImage } = await persistFirstTurn({
          runId: run.id,
          model,
          openingPrompt,
          startedAt: run.startedAt,
          result,
          logTag: "runs.stream",
        });

        // persistFirstTurn already marked the run failed and kept the turn.
        if (missingImage) {
          send({ type: "error", error: "Run failed", details: missingImage, code: "no_image", runId: run.id });
          return;
        }

        devLog.info("runs.stream", `run ${run.id} completed in ${updatedRun.durationMs}ms`, {
          outputTokens: result.outputTokens,
        });

        send({
          type: "done",
          run: updatedRun,
          latestUsage: {
            inputTokens: result.inputTokens,
            outputTokens: result.outputTokens,
            reasoningTokens: result.reasoningTokens,
            cachedInputTokens: result.cachedInputTokens,
            totalTokens: result.totalTokens,
          },
          // Shown only when no answer arrived — see RunModelResult.reasoningText.
          latestReasoning: result.reasoningText,
          latestRefusal: result.refusalText,
          maxTokensUsed: maxTokens ?? challenge.defaultMaxTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
        });
      } catch (error) {
        devLog.error("runs.stream", `run ${run.id} failed`, error, { model });
        const errMeta = summarizeRunModelError(error);
        await markRunFailed({ runId: run.id, startedAt: run.startedAt, errMeta });
        send({
          type: "error",
          error: "Run failed",
          // Full text, upstream messages included — see formatRunModelError.
          details: formatRunModelError(errMeta),
          upstreamStatus: errMeta.status ?? null,
          upstreamProvider: upstreamProviderName(errMeta),
          code: errMeta.code ?? null,
          runId: run.id,
        });
      } finally {
        if (!closed) {
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
