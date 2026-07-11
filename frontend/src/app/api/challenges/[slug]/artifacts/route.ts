import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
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

// POST /api/challenges/:slug/artifacts
// Body: { artifacts: ArtifactInput[] } — appends challenge-level media
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const denied = adminGate();
  if (denied) return denied;

  const { slug } = await params;
  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");

  const challenge = await prisma.challenge.findUnique({ where: { slug }, select: { id: true } });
  if (!challenge) {
    return NextResponse.json({ error: "Challenge not found" }, { status: 404 });
  }

  const inputs = (body.artifacts ?? []) as ArtifactInput[];
  if (!inputs.length) {
    return NextResponse.json({ error: "artifacts array required" }, { status: 400 });
  }

  const created = await prisma.$transaction(
    inputs.map((a) =>
      prisma.artifact.create({
        data: {
          challengeId: challenge.id,
          type: a.type,
          label: a.label ?? null,
          url: a.url ?? null,
          content: a.content ?? null,
          mimeType: a.mimeType ?? null,
          sizeBytes: a.sizeBytes ?? null,
          metadata: a.metadata ? JSON.stringify(a.metadata) : null,
        },
      })
    )
  );

  return NextResponse.json(created, { status: 201 });
}
