import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";

type ArtifactInput = {
  type: string;
  label?: string | null;
  url?: string | null;
  content?: string | null;
  mimeType?: string | null;
  sizeBytes?: number | null;
  metadata?: Record<string, unknown> | null;
};

// POST /api/runs/manual
// Body: {
//   challengeId: string,
//   model: string,
//   runDate?: string,        // ISO date of when conversation happened
//   billingMode?: "api" | "subscription",
//   manualNotes?: string,
//   finalScore?: number,
//   scoreLabel?: string,
//   scoreNotes?: string,
//   artifacts?: ArtifactInput[]
// }
export async function POST(req: NextRequest) {
  const body = await req.json();
  const { challengeId, model } = body as { challengeId?: string; model?: string };

  if (!challengeId || !model) {
    return NextResponse.json(
      { error: "challengeId and model are required" },
      { status: 400 }
    );
  }

  const challenge = await prisma.challenge.findUnique({
    where: { id: challengeId },
    select: { id: true, version: true, mode: true },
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

  const artifacts = (body.artifacts ?? []) as ArtifactInput[];

  const run = await prisma.run.create({
    data: {
      challengeId,
      model,
      provider: "manual",
      status: "completed",
      challengeVersion: challenge.version,
      runDate: body.runDate ? new Date(body.runDate) : null,
      billingMode: body.billingMode ?? null,
      manualNotes: body.manualNotes ?? null,
      finalScore: body.finalScore ?? null,
      scoreLabel: body.scoreLabel ?? null,
      scoreNotes: body.scoreNotes ?? null,
      completedAt: new Date(),
      artifacts: artifacts.length
        ? {
            create: artifacts.map((a) => ({
              type: a.type,
              label: a.label ?? null,
              url: a.url ?? null,
              content: a.content ?? null,
              mimeType: a.mimeType ?? null,
              sizeBytes: a.sizeBytes ?? null,
              metadata: a.metadata ? JSON.stringify(a.metadata) : null,
            })),
          }
        : undefined,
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
      artifacts: true,
    },
  });

  return NextResponse.json(run, { status: 201 });
}
