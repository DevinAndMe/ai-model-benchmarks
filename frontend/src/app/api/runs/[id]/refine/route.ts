import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { runModel, type ChatMessage } from "@/lib/openrouter";
import { storeGeneratedImage } from "@/lib/s3";

type Params = { params: Promise<{ id: string }> };

// POST /api/runs/:id/refine — submit a follow-up user message for the next turn
export async function POST(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const { refinementPrompt, temperature, maxTokens } = await req.json();

  if (typeof refinementPrompt !== "string" || !refinementPrompt.trim()) {
    return NextResponse.json(
      { error: "refinementPrompt is required" },
      { status: 400 }
    );
  }

  const run = await prisma.run.findUnique({
    where: { id },
    include: {
      challenge: true,
      turns: { orderBy: { turnNumber: "desc" }, take: 1 },
    },
  });

  if (!run) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

  const currentTurnCount = await prisma.turn.count({ where: { runId: id } });

  if (currentTurnCount >= run.challenge.maxTurns) {
    return NextResponse.json(
      { error: `Max turns (${run.challenge.maxTurns}) reached` },
      { status: 400 }
    );
  }

  const lastTurn = run.turns[0];
  if (!lastTurn) {
    return NextResponse.json(
      { error: "Cannot refine a run with no prior turns" },
      { status: 400 }
    );
  }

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

  const nextUserMessage: ChatMessage = { role: "user", content: refinementPrompt };
  const messagesToSend: ChatMessage[] = [...history, nextUserMessage];

  try {
    const modalities: Array<"text" | "image" | "audio"> | undefined =
      run.challenge.type === "image"
        ? ["image", "text"]
        : run.challenge.type === "tts"
        ? ["audio", "text"]
        : undefined;

    const result = await runModel({
      model: run.model,
      messages: messagesToSend,
      temperature: temperature ?? 0.7,
      maxTokens: maxTokens ?? 4096,
      modalities,
    });

    const messagesAfterTurn: ChatMessage[] = [
      ...messagesToSend,
      { role: "assistant", content: result.response },
    ];

    const turn = await prisma.turn.create({
      data: {
        runId: id,
        turnNumber: currentTurnCount + 1,
        userMessage: refinementPrompt,
        response: result.response,
        messages: JSON.stringify(messagesAfterTurn),
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        durationMs: result.durationMs,
        costUsd: result.costUsd,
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
            label: `${run.model} — image ${i + 1}`,
          },
        });
      } catch (err) {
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
      },
    });

    return NextResponse.json(turn, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: "Refinement failed", details: error instanceof Error ? error.message : "Unknown" },
      { status: 500 }
    );
  }
}
