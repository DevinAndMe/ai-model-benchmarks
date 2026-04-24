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
          turns: { orderBy: { turnNumber: "asc" } },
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

  let tagCreates: { tagId: string }[] | null = null;
  if (Array.isArray(body.tags)) {
    tagCreates = await Promise.all(
      (body.tags as string[]).map(async (name) => {
        const tag = await prisma.tag.upsert({
          where: { name },
          update: {},
          create: { name },
        });
        return { tagId: tag.id };
      })
    );
  }

  const challenge = await prisma.challenge.update({
    where: { slug },
    data: {
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      ...(body.details !== undefined ? { details: body.details } : {}),
      ...(body.type !== undefined ? { type: body.type } : {}),
      ...(body.mode !== undefined ? { mode: body.mode } : {}),
      ...(body.openingPrompt !== undefined
        ? { openingPrompt: body.openingPrompt, version: { increment: 1 } }
        : {}),
      ...(body.category !== undefined ? { category: body.category } : {}),
      ...(body.scoringMethod !== undefined ? { scoringMethod: body.scoringMethod } : {}),
      ...(body.maxScore !== undefined ? { maxScore: body.maxScore } : {}),
      ...(body.maxTurns !== undefined ? { maxTurns: body.maxTurns } : {}),
      ...(body.retryPenaltyPct !== undefined ? { retryPenaltyPct: body.retryPenaltyPct } : {}),
      ...(tagCreates !== null
        ? { tags: { deleteMany: {}, create: tagCreates } }
        : {}),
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
