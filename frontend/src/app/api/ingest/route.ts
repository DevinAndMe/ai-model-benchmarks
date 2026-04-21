import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";

// POST /api/ingest — accept results from external harness (CLI tools, coding agents, etc.)
export async function POST(req: NextRequest) {
  // Simple API key auth
  const apiKey = req.headers.get("x-api-key");
  if (apiKey !== process.env.INGEST_API_KEY) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();

  // Validate required fields
  if (!body.challengeId && !body.challengeSlug) {
    return NextResponse.json({ error: "challengeId or challengeSlug required" }, { status: 400 });
  }
  if (!body.model) {
    return NextResponse.json({ error: "model is required" }, { status: 400 });
  }

  // Resolve challenge
  let challengeId = body.challengeId;
  if (!challengeId && body.challengeSlug) {
    const challenge = await prisma.challenge.findUnique({
      where: { slug: body.challengeSlug },
    });
    if (!challenge) {
      return NextResponse.json({ error: "Challenge not found" }, { status: 404 });
    }
    challengeId = challenge.id;
  }

  const challenge = await prisma.challenge.findUnique({ where: { id: challengeId } });
  if (!challenge) {
    return NextResponse.json({ error: "Challenge not found" }, { status: 404 });
  }

  // Create the run with all provided data
  const run = await prisma.run.create({
    data: {
      challengeId,
      model: body.model,
      provider: "external",
      status: body.status ?? "completed",
      startedAt: body.startedAt ? new Date(body.startedAt) : null,
      completedAt: body.completedAt ? new Date(body.completedAt) : new Date(),
      durationMs: body.durationMs ?? null,
      totalInputTokens: body.totalInputTokens ?? 0,
      totalOutputTokens: body.totalOutputTokens ?? 0,
      totalCostUsd: body.totalCostUsd ?? 0,
      finalScore: body.finalScore ?? null,
      scoreLabel: body.scoreLabel ?? null,
      scoreNotes: body.scoreNotes ?? null,
      challengeVersion: body.challengeVersion ?? challenge.version,
      externalId: body.externalId ?? null,
      externalMeta: body.externalMeta ? JSON.stringify(body.externalMeta) : null,

      // Create attempts if provided
      ...(body.attempts?.length
        ? {
            attempts: {
              create: body.attempts.map(
                (a: {
                  attemptNumber: number;
                  promptSent: string;
                  response: string;
                  inputTokens?: number;
                  outputTokens?: number;
                  durationMs?: number;
                  costUsd?: number;
                  rawScore?: number;
                  refinementPrompt?: string;
                  startedAt?: string;
                  completedAt?: string;
                }) => ({
                  attemptNumber: a.attemptNumber,
                  promptSent: a.promptSent,
                  response: a.response,
                  inputTokens: a.inputTokens ?? 0,
                  outputTokens: a.outputTokens ?? 0,
                  durationMs: a.durationMs ?? null,
                  costUsd: a.costUsd ?? 0,
                  rawScore: a.rawScore ?? null,
                  refinementPrompt: a.refinementPrompt ?? null,
                  startedAt: a.startedAt ? new Date(a.startedAt) : null,
                  completedAt: a.completedAt ? new Date(a.completedAt) : null,
                })
              ),
            },
          }
        : {}),

      // Create artifacts if provided
      ...(body.artifacts?.length
        ? {
            artifacts: {
              create: body.artifacts.map(
                (a: {
                  type: string;
                  label?: string;
                  url?: string;
                  content?: string;
                  mimeType?: string;
                  metadata?: Record<string, unknown>;
                }) => ({
                  type: a.type,
                  label: a.label ?? null,
                  url: a.url ?? null,
                  content: a.content ?? null,
                  mimeType: a.mimeType ?? null,
                  metadata: a.metadata ? JSON.stringify(a.metadata) : null,
                })
              ),
            },
          }
        : {}),
    },
    include: {
      attempts: true,
      artifacts: true,
    },
  });

  return NextResponse.json(run, { status: 201 });
}
