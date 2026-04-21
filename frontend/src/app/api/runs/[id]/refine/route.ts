import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { runModel } from "@/lib/openrouter";
import { calculateFinalScore } from "@/lib/scoring";

type Params = { params: Promise<{ id: string }> };

// POST /api/runs/:id/refine — submit a follow-up prompt for refinement
export async function POST(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const { refinementPrompt, temperature, maxTokens } = await req.json();

  const run = await prisma.run.findUnique({
    where: { id },
    include: {
      challenge: true,
      attempts: { orderBy: { attemptNumber: "desc" }, take: 1 },
    },
  });

  if (!run) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

  const currentAttemptCount = await prisma.attempt.count({ where: { runId: id } });

  if (currentAttemptCount >= run.challenge.maxAttempts) {
    return NextResponse.json(
      { error: `Max attempts (${run.challenge.maxAttempts}) reached` },
      { status: 400 }
    );
  }

  const lastAttempt = run.attempts[0];
  // Build the refinement prompt: original response + feedback
  const fullPrompt = `Previous response:\n${lastAttempt.response}\n\nFeedback/refinement request:\n${refinementPrompt}`;

  try {
    const result = await runModel({
      model: run.model,
      prompt: fullPrompt,
      temperature: temperature ?? 0.7,
      maxTokens: maxTokens ?? 4096,
    });

    const attempt = await prisma.attempt.create({
      data: {
        runId: id,
        attemptNumber: currentAttemptCount + 1,
        promptSent: fullPrompt,
        response: result.response,
        refinementPrompt,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        durationMs: result.durationMs,
        costUsd: result.costUsd,
        startedAt: new Date(Date.now() - result.durationMs),
        completedAt: new Date(),
      },
    });

    // Update aggregated run metrics
    await prisma.run.update({
      where: { id },
      data: {
        totalInputTokens: { increment: result.inputTokens },
        totalOutputTokens: { increment: result.outputTokens },
        totalCostUsd: { increment: result.costUsd },
        durationMs: {
          increment: result.durationMs,
        },
      },
    });

    return NextResponse.json(attempt, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: "Refinement failed", details: error instanceof Error ? error.message : "Unknown" },
      { status: 500 }
    );
  }
}
