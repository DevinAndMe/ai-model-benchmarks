import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { parseReasoningEffort } from "@/lib/reasoningEffort";
import { executeRun, readInputMedia, countInputMedia } from "@/lib/runExecution";
import { devLog } from "@/lib/devLog";
import { adminGate } from "@/lib/adminGuard";
import { readJson, badRequest } from "@/lib/apiErrors";

// GET /api/runs — list runs, optionally filtered
export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const challengeId = searchParams.get("challengeId");
  const benchmarkId = searchParams.get("benchmarkId");
  const model = searchParams.get("model");
  const status = searchParams.get("status");
  // One arena fan-out batch (used by the OBS overlay's live polling).
  const arenaSessionId = searchParams.get("arenaSessionId");

  const runs = await prisma.run.findMany({
    where: {
      ...(challengeId ? { challengeId } : {}),
      ...(benchmarkId ? { challenge: { benchmarkId } } : {}),
      ...(model ? { model } : {}),
      ...(status ? { status } : {}),
      ...(arenaSessionId ? { arenaSessionId } : {}),
    },
    include: {
      challenge: {
        select: {
          title: true, slug: true, type: true, scoringMethod: true,
          benchmark: { select: { id: true, title: true, slug: true, color: true } },
        },
      },
      artifacts: true,
      tags: { include: { tag: true } },
      _count: { select: { turns: true } },
      // The overlay needs the answer text; only ship it for session queries so
      // the general runs list stays light.
      ...(arenaSessionId
        ? {
            turns: {
              where: { turnNumber: 1 },
              take: 1,
              select: { response: true, inputTokens: true, outputTokens: true },
            },
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return NextResponse.json(runs);
}

// POST /api/runs — execute a challenge against a model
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

  // How hard to ask the model to think. Omitted (or "default") leaves it to the
  // provider; anything off the ladder is a 400 rather than a field we quietly
  // ignore, which would leave the operator believing the round ran at an effort
  // it never used.
  const effort = parseReasoningEffort(body.reasoningEffort);
  if ("error" in effort) return badRequest(`reasoningEffort ${effort.error}`);

  // Optional input media (vision / clip challenges): images, video clips, audio
  // clips — each a public https URL (or data URL) attached to the opening prompt
  // and persisted as run artifacts for the record. See lib/runExecution.ts.
  const inputMedia = readInputMedia(body);

  // Arena fan-out batch id — one per "Run on all N models" click; retries send
  // the id of the batch they repair. Groups runs for arena history / restore.
  const arenaSessionId: string | null =
    typeof body.arenaSessionId === "string" && body.arenaSessionId.length <= 64
      ? body.arenaSessionId
      : null;

  devLog.info("runs.POST", "received", {
    challengeId, model, temperature, maxTokens, challengeVersionId,
    reasoningEffort: effort.value, inputMedia: countInputMedia(inputMedia), arenaSessionId,
  });

  // Everything from here is the shared run lifecycle (challenge + version
  // resolution, the run row, input persistence, the model call, the turn). It
  // lives in lib/runExecution.ts because the headless batch runner needs the
  // identical sequence with no HTTP anywhere near it — see executeRun's header.
  const outcome = await executeRun({
    challengeId,
    model,
    maxTokens: typeof maxTokens === "number" ? maxTokens : null,
    temperature: typeof temperature === "number" ? temperature : null,
    reasoningEffort: effort.value,
    media: inputMedia,
    arenaSessionId,
    challengeVersionId: typeof challengeVersionId === "string" ? challengeVersionId : null,
    logTag: "runs.POST",
  });

  if (!outcome.ok) {
    return NextResponse.json(
      outcome.kind === "rejected"
        ? { error: outcome.error }
        : {
            error: outcome.error,
            details: outcome.details,
            // Surface the upstream HTTP status / code so the UI can show a
            // friendly, actionable message (429 = overloaded, 404 = no
            // endpoints, etc.).
            upstreamStatus: outcome.upstreamStatus,
            upstreamProvider: outcome.upstreamProvider,
            code: outcome.code,
            // A failed run can still have thinking on record (an image run that
            // stopped before drawing), and the column offers it like any other.
            runId: outcome.runId,
            latestReasoning: outcome.reasoningText ?? "",
          },
      { status: outcome.httpStatus }
    );
  }

  // Attach the full token breakdown for this completion so the Arena can show
  // reasoning/cached counts live without re-parsing the raw payload.
  return NextResponse.json(
    {
      ...outcome.run,
      latestUsage: outcome.latestUsage,
      // The model's thinking, when there is any. The Arena shows it only when
      // there is no answer to show — a run that spent its whole ceiling on
      // reasoning has something to display, and "(no text returned)" was a lie.
      latestReasoning: outcome.latestReasoning,
      latestRefusal: outcome.latestRefusal,
      // What the answer was actually given room for, so a truncated column can
      // name the number the operator needs to raise.
      maxTokensUsed: outcome.maxTokensUsed,
    },
    { status: 201 }
  );
}
