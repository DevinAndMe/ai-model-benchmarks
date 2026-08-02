import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  runModel,
  runModelStream,
  resolveModalities,
  summarizeRunModelError,
} from "@/lib/openrouter";
import { isScriptModel, runScriptModel } from "@/lib/scriptModels";
import { persistFirstTurn, markRunFailed } from "@/lib/runExecution";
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
//   data: {"type":"error","error":"…","details":"…","upstreamStatus":429}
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

  const inputImageUrls: string[] = Array.isArray(body.inputImageUrls)
    ? body.inputImageUrls.filter((u: unknown): u is string => typeof u === "string" && u.length > 0)
    : [];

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

  // Everything is validated — create the run row, then stream.
  const run = await prisma.run.create({
    data: {
      challengeId,
      model,
      status: "running",
      startedAt: new Date(),
      challengeVersionId: version.id,
      ...(arenaSessionId ? { arenaSessionId } : {}),
    },
  });

  for (let i = 0; i < inputImageUrls.length; i++) {
    await prisma.artifact.create({
      data: {
        runId: run.id,
        type: "image",
        url: inputImageUrls[i],
        label: inputImageUrls.length > 1 ? `Input image ${i + 1}` : "Input image",
        metadata: JSON.stringify({ role: "input" }),
      },
    });
  }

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
        } else if (modalities && modalities.length) {
          result = await runModel({
            model,
            prompt: openingPrompt,
            temperature: temperature ?? 0.7,
            maxTokens: maxTokens ?? 8000,
            modalities,
            inputImages: inputImageUrls.map((url) => ({ source: url, mimeType: null })),
          });
        } else {
          result = await runModelStream(
            {
              model,
              prompt: openingPrompt,
              temperature: temperature ?? 0.7,
              maxTokens: maxTokens ?? 8000,
              inputImages: inputImageUrls.map((url) => ({ source: url, mimeType: null })),
            },
            (text) => send({ type: "delta", text })
          );
        }

        const { updatedRun } = await persistFirstTurn({
          runId: run.id,
          model,
          openingPrompt,
          startedAt: run.startedAt,
          result,
          logTag: "runs.stream",
        });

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
        });
      } catch (error) {
        devLog.error("runs.stream", `run ${run.id} failed`, error, { model });
        const errMeta = summarizeRunModelError(error);
        await markRunFailed({ runId: run.id, startedAt: run.startedAt, errMeta });
        send({
          type: "error",
          error: "Run failed",
          details: errMeta.message,
          upstreamStatus: errMeta.status ?? null,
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
