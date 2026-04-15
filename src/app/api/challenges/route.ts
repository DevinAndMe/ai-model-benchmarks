import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";

// GET /api/challenges — list all challenges
export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const type = searchParams.get("type");
  const category = searchParams.get("category");
  const tag = searchParams.get("tag");

  const challenges = await prisma.challenge.findMany({
    where: {
      ...(type ? { type } : {}),
      ...(category ? { category } : {}),
      ...(tag ? { tags: { some: { tag: { name: tag } } } } : {}),
    },
    include: {
      tags: { include: { tag: true } },
      runs: {
        select: {
          id: true,
          model: true,
          status: true,
          finalScore: true,
          scoreLabel: true,
          durationMs: true,
          totalInputTokens: true,
          totalOutputTokens: true,
          challengeVersion: true,
          createdAt: true,
        },
        orderBy: { finalScore: "desc" },
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  return NextResponse.json(challenges);
}

// POST /api/challenges — create a new challenge
export async function POST(req: NextRequest) {
  const body = await req.json();

  const slug =
    body.slug ??
    body.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");

  const challenge = await prisma.challenge.create({
    data: {
      title: body.title,
      slug,
      description: body.description,
      type: body.type ?? "text",
      category: body.category ?? null,
      promptTemplate: body.promptTemplate,
      scoringMethod: body.scoringMethod ?? "numeric",
      maxScore: body.maxScore ?? 100,
      maxAttempts: body.maxAttempts ?? 1,
      retryPenaltyPct: body.retryPenaltyPct ?? 10,
      ...(body.tags?.length
        ? {
            tags: {
              create: await Promise.all(
                body.tags.map(async (tagName: string) => {
                  const tag = await prisma.tag.upsert({
                    where: { name: tagName },
                    update: {},
                    create: { name: tagName },
                  });
                  return { tagId: tag.id };
                })
              ),
            },
          }
        : {}),
    },
    include: { tags: { include: { tag: true } } },
  });

  return NextResponse.json(challenge, { status: 201 });
}
