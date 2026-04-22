import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { runModel } from "@/lib/openrouter";
import { storeGeneratedImage } from "@/lib/s3";
import { calculateFinalScore } from "@/lib/scoring";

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
  const body = await req.json();
  const { challengeId, model, temperature, maxTokens } = body;

  // Fetch the challenge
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
  if (!challenge.openingPrompt) {
    return NextResponse.json(
      { error: "Challenge has no openingPrompt; cannot run via OpenRouter" },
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
      challengeVersion: challenge.version,
    },
  });

  // Execute the first turn
  try {
    const openingPrompt = challenge.openingPrompt; // TODO: support {{variable}} interpolation

    // For image/video/tts challenges, request the matching output modality.
    // OpenRouter forwards `modalities` to the provider for image-capable models.
    const modalities: Array<"text" | "image" | "audio"> | undefined =
      challenge.type === "image"
        ? ["image", "text"]
        : challenge.type === "tts"
        ? ["audio", "text"]
        : undefined;

    const result = await runModel({
      model,
      prompt: openingPrompt,
      temperature: temperature ?? 0.7,
      maxTokens: maxTokens ?? 4096,
      modalities,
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
      },
      include: {
        challenge: { select: { title: true, slug: true, type: true, scoringMethod: true } },
        turns: { include: { artifacts: true } },
        artifacts: true,
        tags: { include: { tag: true } },
      },
    });

    return NextResponse.json(updatedRun, { status: 201 });
  } catch (error) {
    // Mark run as failed
    await prisma.run.update({
      where: { id: run.id },
      data: {
        status: "failed",
        completedAt: new Date(),
        scoreNotes: error instanceof Error ? error.message : "Unknown error",
      },
    });

    return NextResponse.json(
      { error: "Run failed", details: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}
