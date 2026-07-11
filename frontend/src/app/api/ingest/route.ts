import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { readJson, badRequest } from "@/lib/apiErrors";

// POST /api/ingest — accept results from external harness (CLI tools, coding agents, etc.)
export async function POST(req: NextRequest) {
  // Simple API key auth. Refuse outright if no key is configured, so an unset
  // env var can never collapse into "anyone with an empty header gets in".
  const configured = process.env.INGEST_API_KEY;
  if (!configured) {
    return NextResponse.json(
      { error: "Ingest endpoint is not configured" },
      { status: 503 }
    );
  }
  const apiKey = req.headers.get("x-api-key");
  if (apiKey !== configured) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");

  // Validate required fields
  if (!body.challengeId && !body.challengeSlug) {
    return NextResponse.json({ error: "challengeId or challengeSlug required" }, { status: 400 });
  }
  if (!body.model) {
    return NextResponse.json({ error: "model is required" }, { status: 400 });
  }
  // Every turn needs a response — catch it here as a 400 rather than letting
  // the nested Prisma create blow up as a 500.
  const rawTurnsInput = body.turns ?? body.attempts;
  if (rawTurnsInput !== undefined) {
    if (!Array.isArray(rawTurnsInput)) {
      return badRequest("turns must be an array");
    }
    for (let i = 0; i < rawTurnsInput.length; i++) {
      if (typeof rawTurnsInput[i]?.response !== "string") {
        return badRequest(`turns[${i}].response is required and must be a string`);
      }
    }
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

  // Resolve the version snapshot for this run. Callers can specify either:
  //   - challengeVersionId (preferred, exact)
  //   - challengeMajorVersion + challengeMinorVersion (looked up)
  // If neither is given we default to the challenge's current version.
  const version = body.challengeVersionId
    ? await prisma.challengeVersion.findFirst({
        where: { id: body.challengeVersionId, challengeId: challenge.id },
        select: { id: true },
      })
    : await prisma.challengeVersion.findFirst({
        where: {
          challengeId: challenge.id,
          majorVersion: body.challengeMajorVersion ?? challenge.majorVersion,
          minorVersion: body.challengeMinorVersion ?? challenge.minorVersion,
        },
        select: { id: true },
      });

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
      challengeVersionId: version?.id ?? null,
      externalId: body.externalId ?? null,
      externalMeta: body.externalMeta ? JSON.stringify(body.externalMeta) : null,

      // Create turns if provided. Accepts either `turns` (preferred) or the legacy
      // `attempts` key from older harness clients.
      ...(() => {
        const rawTurns = body.turns ?? body.attempts;
        if (!rawTurns?.length) return {};
        type TurnInput = {
          turnNumber?: number;
          attemptNumber?: number; // legacy alias
          userMessage?: string;
          promptSent?: string; // legacy alias
          response: string;
          messages?: Array<{ role: "system" | "user" | "assistant"; content: string }>;
          inputTokens?: number;
          outputTokens?: number;
          durationMs?: number;
          costUsd?: number;
          rawScore?: number;
          startedAt?: string;
          completedAt?: string;
        };
        return {
          turns: {
            create: (rawTurns as TurnInput[]).map((t) => ({
              turnNumber: t.turnNumber ?? t.attemptNumber ?? 1,
              userMessage: t.userMessage ?? t.promptSent ?? "",
              response: t.response,
              messages: t.messages ? JSON.stringify(t.messages) : null,
              inputTokens: t.inputTokens ?? 0,
              outputTokens: t.outputTokens ?? 0,
              durationMs: t.durationMs ?? null,
              costUsd: t.costUsd ?? 0,
              rawScore: t.rawScore ?? null,
              startedAt: t.startedAt ? new Date(t.startedAt) : null,
              completedAt: t.completedAt ? new Date(t.completedAt) : null,
            })),
          },
        };
      })(),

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
      turns: true,
      artifacts: true,
    },
  });

  return NextResponse.json(run, { status: 201 });
}
