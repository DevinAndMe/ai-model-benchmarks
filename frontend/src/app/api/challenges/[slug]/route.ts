import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";

type Params = { params: Promise<{ slug: string }> };

// GET /api/challenges/:slug
export async function GET(_req: NextRequest, { params }: Params) {
  const { slug } = await params;
  const challenge = await prisma.challenge.findUnique({
    where: { slug },
    include: {
      benchmark: { select: { id: true, title: true, slug: true, color: true } },
      tags: { include: { tag: true } },
      artifacts: { orderBy: { createdAt: "asc" } },
      runs: {
        include: {
          attempts: { orderBy: { attemptNumber: "asc" } },
          artifacts: true,
          tags: { include: { tag: true } },
        },
        orderBy: { finalScore: "desc" },
      },
    },
  });

  if (!challenge) {
    return NextResponse.json({ error: "Challenge not found" }, { status: 404 });
  }

  return NextResponse.json(challenge);
}

// PATCH /api/challenges/:slug — update a challenge
export async function PATCH(req: NextRequest, { params }: Params) {
  const { slug } = await params;
  const body = await req.json();

  const challenge = await prisma.challenge.update({
    where: { slug },
    data: {
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      ...(body.details !== undefined ? { details: body.details } : {}),
      ...(body.mode !== undefined ? { mode: body.mode } : {}),
      ...(body.promptTemplate !== undefined
        ? { promptTemplate: body.promptTemplate, version: { increment: 1 } }
        : {}),
      ...(body.category !== undefined ? { category: body.category } : {}),
      ...(body.maxAttempts !== undefined ? { maxAttempts: body.maxAttempts } : {}),
      ...(body.retryPenaltyPct !== undefined ? { retryPenaltyPct: body.retryPenaltyPct } : {}),
    },
    include: {
      tags: { include: { tag: true } },
      artifacts: { orderBy: { createdAt: "asc" } },
    },
  });

  return NextResponse.json(challenge);
}

// DELETE /api/challenges/:slug
export async function DELETE(_req: NextRequest, { params }: Params) {
  const { slug } = await params;
  await prisma.challenge.delete({ where: { slug } });
  return NextResponse.json({ ok: true });
}
