import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  runModel,
  resolveModalities,
  summarizeRunModelError,
  type ChatMessage,
} from "@/lib/openrouter";
import { storeGeneratedImage } from "@/lib/s3";
import { devLog } from "@/lib/devLog";
import { adminGate } from "@/lib/adminGuard";

type Params = { params: Promise<{ id: string }> };

// POST /api/runs/:id/resubmit — fire the original opening prompt again with NO
// shared history. Only valid for chainMode = "sampler" challenges: the point of
// a sampler is to observe distribution / bias across independent generations of
// the same prompt, so each turn must be a clean submission.
export async function POST(req: NextRequest, { params }: Params) {
  const denied = adminGate();
  if (denied) return denied;

  const { id } = await params;
  const { temperature, maxTokens } = await req.json().catch(() => ({}));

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

  if (currentTurnCount >= run.challenge.maxTurns) {
    return NextResponse.json(
      { error: `Max samples (${run.challenge.maxTurns}) reached` },
      { status: 400 }
    );
  }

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

  try {
    const modalities = await resolveModalities(run.model, run.challenge.type);

    devLog.info("runs.resubmit", `run ${id} → resubmitting on ${run.model} (sample ${currentTurnCount + 1})`, {
      promptLength: openingPrompt.length,
    });

    const result = await runModel({
      model: run.model,
      prompt: openingPrompt,
      temperature: temperature ?? 0.7,
      maxTokens: maxTokens ?? 8000, // match POST /api/runs' default
      modalities,
    });

    devLog.info("runs.resubmit", `openrouter responded in ${result.durationMs}ms`, {
      run: id,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      images: result.images.length,
    });

    // Sampler messages capture ONLY this resubmission's exchange — no prior
    // turns' history, because the model never saw it.
    const messagesAfterTurn: ChatMessage[] = [
      { role: "user", content: openingPrompt },
      { role: "assistant", content: result.response },
    ];

    const turn = await prisma.turn.create({
      data: {
        runId: id,
        turnNumber: currentTurnCount + 1,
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
        startedAt: new Date(Date.now() - result.durationMs),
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

    await prisma.run.update({
      where: { id },
      data: {
        totalInputTokens: { increment: result.inputTokens },
        totalOutputTokens: { increment: result.outputTokens },
        totalCostUsd: { increment: result.costUsd },
        durationMs: { increment: result.durationMs },
        openrouterId: result.openrouterId,
        providerName: result.providerName,
        resolvedModel: result.resolvedModel,
        finishReason: result.finishReason,
      },
    });

    return NextResponse.json(turn, { status: 201 });
  } catch (error) {
    devLog.error("runs.resubmit", `run ${id} resubmit failed`, error, { model: run.model });
    const errMeta = summarizeRunModelError(error);

    // Sampler runs: a single sample failure shouldn't mark the whole run as failed.
    // Earlier samples are still meaningful. Return the error but leave run.status alone.
    return NextResponse.json(
      { error: "Resubmit failed", details: errMeta.message },
      { status: 500 }
    );
  }
}
