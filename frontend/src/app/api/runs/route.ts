import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  runModel,
  resolveModalities,
  resolveReasoningEffort,
  summarizeRunModelError,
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
  countInputMedia,
} from "@/lib/runExecution";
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

  // Fetch the challenge
  const challenge = await prisma.challenge.findUnique({ where: { id: challengeId } });
  if (!challenge) {
    devLog.warn("runs.POST", "challenge not found", { challengeId });
    return NextResponse.json({ error: "Challenge not found" }, { status: 404 });
  }
  if (challenge.mode === "manual") {
    devLog.warn("runs.POST", "manual-only challenge rejected", { slug: challenge.slug });
    return NextResponse.json(
      { error: "This challenge is manual-only. Use POST /api/runs/manual." },
      { status: 400 }
    );
  }

  // Resolve the version to run. If the caller specifies challengeVersionId, we
  // run that historical snapshot's prompt. Otherwise we run the latest, which
  // is the row matching the challenge's current major.minor.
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

  if (!version) {
    devLog.warn("runs.POST", "challenge version not found", {
      slug: challenge.slug,
      challengeVersionId,
    });
    return NextResponse.json(
      { error: "Challenge version not found for this challenge" },
      { status: 400 }
    );
  }

  const openingPromptForRun = version.openingPrompt;
  if (!openingPromptForRun) {
    devLog.warn("runs.POST", "challenge version has empty openingPrompt", {
      slug: challenge.slug,
    });
    return NextResponse.json(
      { error: "Selected version has no openingPrompt; cannot run via OpenRouter" },
      { status: 400 }
    );
  }

  // Settled before the run row exists, so the row can record what this run was
  // attempting even if the call then fails. Comes back null for a model that
  // doesn't take the parameter — and null on the row means, precisely, "no
  // reasoning field was sent". See resolveReasoningEffort.
  const reasoningEffort = await resolveReasoningEffort(
    model,
    effort.value,
    isReasoningEffort(challenge.defaultReasoningEffort)
      ? challenge.defaultReasoningEffort
      : null
  );

  // Create the run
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

  devLog.info("runs.POST", `run ${run.id} created → calling ${model}`, {
    challenge: challenge.slug,
    type: challenge.type,
    version: `${version.majorVersion}.${version.minorVersion}`,
    promptLength: openingPromptForRun.length,
  });

  await persistInputMedia(run.id, inputMedia);

  // Execute the first turn
  try {
    const openingPrompt = openingPromptForRun; // TODO: support {{variable}} interpolation

    // `script/…` ids are served by local CLIs, not OpenRouter — see
    // lib/scriptModels.ts. They return the same RunModelResult shape, so
    // everything below this branch is provider-agnostic.
    let result;
    if (isScriptModel(model)) {
      result = await runScriptModel(model, { prompt: openingPrompt });
    } else {
      // Pick modalities from the model's actual outputModalities (cached) so
      // pure-image models like Flux get ["image"] and image+caption models get
      // ["image","text"]. See resolveModalities for the rationale.
      const modalities = await resolveModalities(model, challenge.type);

      result = await runModel({
        model,
        prompt: openingPrompt,
        temperature: temperature ?? 0.7,
        // The challenge's own budget when the caller doesn't name one: the task
        // is what decides how much room an answer needs, and a batch job that
        // needs 32k must not silently get 8k because a script forgot to ask.
        maxTokens: maxTokens ?? challenge.defaultMaxTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
        // Already resolved (and already recorded on the run) above.
        reasoningEffort,
        modalities,
        ...(await resolveInputMedia(inputMedia)),
      });
    }

    devLog.info("runs.POST", `openrouter responded in ${result.durationMs}ms`, {
      run: run.id,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      responseChars: result.response.length,
      images: result.images.length,
    });

    // Persist turn + output images + aggregated run metrics (shared with the
    // SSE streaming route — see src/lib/runExecution.ts).
    const { updatedRun } = await persistFirstTurn({
      runId: run.id,
      model,
      openingPrompt,
      startedAt: run.startedAt,
      result,
      logTag: "runs.POST",
    });

    devLog.info("runs.POST", `run ${run.id} completed in ${updatedRun.durationMs}ms`, {
      reasoningTokens: result.reasoningTokens,
      cachedInputTokens: result.cachedInputTokens,
    });
    // Attach the full token breakdown for this completion so the Arena can show
    // reasoning/cached counts live without re-parsing the raw payload.
    return NextResponse.json(
      {
        ...updatedRun,
        latestUsage: {
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          reasoningTokens: result.reasoningTokens,
          cachedInputTokens: result.cachedInputTokens,
          totalTokens: result.totalTokens,
        },
        // The model's thinking, when there is any. The Arena shows it only when
        // there is no answer to show — a run that spent its whole ceiling on
        // reasoning has something to display, and "(no text returned)" was a lie.
        latestReasoning: result.reasoningText,
        // What the answer was actually given room for, so a truncated column can
        // name the number the operator needs to raise.
        maxTokensUsed: maxTokens ?? challenge.defaultMaxTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
      },
      { status: 201 }
    );
  } catch (error) {
    devLog.error("runs.POST", `run ${run.id} failed`, error, { challenge: challenge.slug, model });

    const errMeta = summarizeRunModelError(error);
    await markRunFailed({ runId: run.id, startedAt: run.startedAt, errMeta });

    return NextResponse.json(
      {
        error: "Run failed",
        details: errMeta.message,
        // Surface the upstream HTTP status / code so the UI can show a friendly,
        // actionable message (429 = overloaded, 404 = no endpoints, etc.).
        upstreamStatus: errMeta.status ?? null,
        code: errMeta.code ?? null,
      },
      { status: 500 }
    );
  }
}
