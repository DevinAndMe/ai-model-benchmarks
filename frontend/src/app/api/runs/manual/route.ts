import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import type { ChatMessage } from "@/lib/openrouter";
import { adminGate } from "@/lib/adminGuard";
import { readJson, badRequest } from "@/lib/apiErrors";

type ArtifactInput = {
  type: string;
  label?: string | null;
  url?: string | null;
  content?: string | null;
  mimeType?: string | null;
  sizeBytes?: number | null;
  metadata?: Record<string, unknown> | null;
};

type ManualTurnInput = {
  userMessage: string;
  response: string;
  artifacts?: ArtifactInput[];
};

// POST /api/runs/manual
// Body: {
//   challengeId: string,
//   model: string,
//   runDate?: string,
//   billingMode?: "api" | "subscription",
//   manualNotes?: string,
//   finalScore?: number,
//   scoreLabel?: string,
//   scoreNotes?: string,
//   systemPrompt?: string,                    // prepended to every turn's messages[]
//   turns?: ManualTurnInput[],                // each pair becomes a Turn row
//   artifacts?: ArtifactInput[],              // run-level evidence
// }
export async function POST(req: NextRequest) {
  const denied = adminGate();
  if (denied) return denied;

  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");
  const { challengeId, model } = body as { challengeId?: string; model?: string };

  if (!challengeId || !model) {
    return NextResponse.json(
      { error: "challengeId and model are required" },
      { status: 400 }
    );
  }

  const challenge = await prisma.challenge.findUnique({
    where: { id: challengeId },
    select: { id: true, majorVersion: true, minorVersion: true, mode: true },
  });
  if (!challenge) {
    return NextResponse.json({ error: "Challenge not found" }, { status: 404 });
  }
  if (challenge.mode === "automatic") {
    return NextResponse.json(
      { error: "This challenge is configured as automatic-only" },
      { status: 400 }
    );
  }

  // Resolve the version snapshot. Defaults to current; caller can pin to an
  // older version for manual runs of pre-refinement prompts.
  const version = body.challengeVersionId
    ? await prisma.challengeVersion.findFirst({
        where: { id: body.challengeVersionId, challengeId: challenge.id },
        select: { id: true },
      })
    : await prisma.challengeVersion.findFirst({
        where: {
          challengeId: challenge.id,
          majorVersion: challenge.majorVersion,
          minorVersion: challenge.minorVersion,
        },
        select: { id: true },
      });

  const runArtifacts = (body.artifacts ?? []) as ArtifactInput[];
  const turnInputs = (body.turns ?? []) as ManualTurnInput[];
  const systemPrompt = typeof body.systemPrompt === "string" && body.systemPrompt.trim()
    ? body.systemPrompt
    : null;

  // Build accumulated messages[] for each turn.
  const systemPrefix: ChatMessage[] = systemPrompt
    ? [{ role: "system", content: systemPrompt }]
    : [];
  const turnsToCreate = turnInputs.map((turn, i) => {
    const priorPairs: ChatMessage[] = turnInputs.slice(0, i).flatMap((t) => [
      { role: "user", content: t.userMessage },
      { role: "assistant", content: t.response },
    ]);
    const accumulated: ChatMessage[] = [
      ...systemPrefix,
      ...priorPairs,
      { role: "user", content: turn.userMessage },
      { role: "assistant", content: turn.response },
    ];
    const turnArtifacts = turn.artifacts ?? [];
    return {
      turnNumber: i + 1,
      userMessage: turn.userMessage,
      response: turn.response,
      messages: JSON.stringify(accumulated),
      completedAt: new Date(),
      ...(turnArtifacts.length
        ? {
            artifacts: {
              create: turnArtifacts.map((a) => ({
                type: a.type,
                label: a.label ?? null,
                url: a.url ?? null,
                content: a.content ?? null,
                mimeType: a.mimeType ?? null,
                sizeBytes: a.sizeBytes ?? null,
                metadata: a.metadata ? JSON.stringify(a.metadata) : null,
              })),
            },
          }
        : {}),
    };
  });

  const run = await prisma.run.create({
    data: {
      challengeId,
      model,
      provider: "manual",
      status: "completed",
      challengeVersionId: version?.id ?? null,
      runDate: body.runDate ? new Date(body.runDate) : null,
      billingMode: body.billingMode ?? null,
      manualNotes: body.manualNotes ?? null,
      finalScore: body.finalScore ?? null,
      scoreLabel: body.scoreLabel ?? null,
      scoreNotes: body.scoreNotes ?? null,
      completedAt: new Date(),
      ...(runArtifacts.length
        ? {
            artifacts: {
              create: runArtifacts.map((a) => ({
                type: a.type,
                label: a.label ?? null,
                url: a.url ?? null,
                content: a.content ?? null,
                mimeType: a.mimeType ?? null,
                sizeBytes: a.sizeBytes ?? null,
                metadata: a.metadata ? JSON.stringify(a.metadata) : null,
              })),
            },
          }
        : {}),
      ...(turnsToCreate.length ? { turns: { create: turnsToCreate } } : {}),
    },
    include: {
      challenge: {
        select: {
          title: true,
          slug: true,
          type: true,
          scoringMethod: true,
          benchmark: { select: { id: true, title: true, slug: true, color: true } },
        },
      },
      turns: { include: { artifacts: true } },
      artifacts: true,
    },
  });

  return NextResponse.json(run, { status: 201 });
}
