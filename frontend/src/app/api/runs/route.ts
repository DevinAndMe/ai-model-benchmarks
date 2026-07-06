import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { runModel, resolveModalities, summarizeRunModelError } from "@/lib/openrouter";
import { storeGeneratedImage } from "@/lib/s3";
import { devLog } from "@/lib/devLog";
import { adminGate } from "@/lib/adminGuard";

// GET /api/runs — list runs, optionally filtered
export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const challengeId = searchParams.get("challengeId");
  const benchmarkId = searchParams.get("benchmarkId");
  const model = searchParams.get("model");
  const status = searchParams.get("status");

  const runs = await prisma.run.findMany({
    where: {
      ...(challengeId ? { challengeId } : {}),
      ...(benchmarkId ? { challenge: { benchmarkId } } : {}),
      ...(model ? { model } : {}),
      ...(status ? { status } : {}),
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

  const body = await req.json();
  const { challengeId, model, temperature, maxTokens, challengeVersionId } = body;

  // Optional input images (vision challenges). Accept a list of image sources —
  // each a data URL or an https URL that OpenRouter can fetch. These are attached
  // to the opening prompt and also persisted as run artifacts for the record.
  const inputImageUrls: string[] = Array.isArray(body.inputImageUrls)
    ? body.inputImageUrls.filter((u: unknown): u is string => typeof u === "string" && u.length > 0)
    : [];

  // Arena fan-out batch id — one per "Run on all N models" click; retries send
  // the id of the batch they repair. Groups runs for arena history / restore.
  const arenaSessionId: string | null =
    typeof body.arenaSessionId === "string" && body.arenaSessionId.length <= 64
      ? body.arenaSessionId
      : null;

  devLog.info("runs.POST", "received", {
    challengeId, model, temperature, maxTokens, challengeVersionId,
    inputImages: inputImageUrls.length, arenaSessionId,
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

  // Create the run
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

  devLog.info("runs.POST", `run ${run.id} created → calling ${model}`, {
    challenge: challenge.slug,
    type: challenge.type,
    version: `${version.majorVersion}.${version.minorVersion}`,
    promptLength: openingPromptForRun.length,
  });

  // Persist input images as run artifacts up front, so the frame is preserved
  // with the run even if the completion later fails. metadata.role = "input"
  // distinguishes these from model-generated output artifacts.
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

  // Execute the first turn
  try {
    const openingPrompt = openingPromptForRun; // TODO: support {{variable}} interpolation

    // Pick modalities from the model's actual outputModalities (cached) so
    // pure-image models like Flux get ["image"] and image+caption models get
    // ["image","text"]. See resolveModalities for the rationale.
    const modalities = await resolveModalities(model, challenge.type);

    const result = await runModel({
      model,
      prompt: openingPrompt,
      temperature: temperature ?? 0.7,
      maxTokens: maxTokens ?? 8000,
      modalities,
      inputImages: inputImageUrls.map((url) => ({ source: url, mimeType: null })),
    });

    devLog.info("runs.POST", `openrouter responded in ${result.durationMs}ms`, {
      run: run.id,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      responseChars: result.response.length,
      images: result.images.length,
    });

    // Full chat state after this turn. Refinement turns reload this and append.
    const messagesAfterTurn = [
      { role: "user" as const, content: openingPrompt },
      { role: "assistant" as const, content: result.response },
    ];

    const turn = await prisma.turn.create({
      data: {
        runId: run.id,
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
        startedAt: run.startedAt,
        completedAt: new Date(),
      },
    });

    // Persist any images returned by the model. Uploaded to S3 and linked as
    // artifacts on both the run and this turn.
    if (result.images.length > 0) {
      for (let i = 0; i < result.images.length; i++) {
        try {
          const stored = await storeGeneratedImage(
            result.images[i].source,
            `runs/${run.id}`,
            `image-${turn.turnNumber}-${i + 1}`
          );
          devLog.info("runs.POST", `image ${i + 1} uploaded → ${stored.key}`, {
            run: run.id,
            sizeBytes: stored.sizeBytes,
          });
          await prisma.artifact.create({
            data: {
              runId: run.id,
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
          devLog.error("runs.POST", `image ${i + 1} upload failed`, err, { run: run.id });
          await prisma.artifact.create({
            data: {
              runId: run.id,
              turnId: turn.id,
              type: "text",
              label: "Image upload failed",
              content:
                err instanceof Error ? err.message : "Unknown error uploading generated image",
            },
          });
        }
      }
    }

    // Update the run with aggregated metrics
    const completedAt = new Date();
    const updatedRun = await prisma.run.update({
      where: { id: run.id },
      data: {
        status: "completed",
        completedAt,
        durationMs: completedAt.getTime() - (run.startedAt?.getTime() ?? completedAt.getTime()),
        totalInputTokens: result.inputTokens,
        totalOutputTokens: result.outputTokens,
        totalCostUsd: result.costUsd,
        openrouterId: result.openrouterId,
        providerName: result.providerName,
        resolvedModel: result.resolvedModel,
        finishReason: result.finishReason,
      },
      include: {
        challenge: { select: { title: true, slug: true, type: true, scoringMethod: true } },
        turns: { include: { artifacts: true } },
        artifacts: true,
        tags: { include: { tag: true } },
      },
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
      },
      { status: 201 }
    );
  } catch (error) {
    devLog.error("runs.POST", `run ${run.id} failed`, error, { challenge: challenge.slug, model });

    const failedAt = new Date();
    const errMeta = summarizeRunModelError(error);

    await prisma.run.update({
      where: { id: run.id },
      data: {
        status: "failed",
        completedAt: failedAt,
        durationMs: failedAt.getTime() - (run.startedAt?.getTime() ?? failedAt.getTime()),
        errorMessage: errMeta.message,
        externalMeta: JSON.stringify(errMeta),
      },
    });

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
