import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { adminGate } from "@/lib/adminGuard";
import { isRecordNotFound } from "@/lib/apiErrors";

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
      versions: {
        orderBy: [{ majorVersion: "desc" }, { minorVersion: "desc" }],
      },
      runs: {
        include: {
          turns: { orderBy: { turnNumber: "asc" } },
          artifacts: true,
          tags: { include: { tag: true } },
          challengeVersion: {
            select: { id: true, majorVersion: true, minorVersion: true },
          },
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

// PATCH /api/challenges/:slug — update a challenge.
//
// When `openingPrompt` differs from the stored one, the caller MUST also send
// `versionBump` ("major" | "minor") and a non-empty `changeNote`. We then bump
// the version counters and create a ChallengeVersion snapshot row. Title /
// description / scoring tweaks do NOT bump the version — they overwrite in
// place.
export async function PATCH(req: NextRequest, { params }: Params) {
  const denied = adminGate();
  if (denied) return denied;

  const { slug } = await params;
  const body = await req.json();

  const existing = await prisma.challenge.findUnique({
    where: { slug },
    select: {
      id: true,
      openingPrompt: true,
      majorVersion: true,
      minorVersion: true,
    },
  });
  if (!existing) {
    return NextResponse.json({ error: "Challenge not found" }, { status: 404 });
  }

  const promptChanged =
    body.openingPrompt !== undefined && body.openingPrompt !== existing.openingPrompt;

  let nextMajor = existing.majorVersion;
  let nextMinor = existing.minorVersion;

  if (promptChanged) {
    const bump = body.versionBump;
    const note = typeof body.changeNote === "string" ? body.changeNote.trim() : "";
    if (bump !== "major" && bump !== "minor") {
      return NextResponse.json(
        { error: "Opening prompt changed; versionBump must be 'major' or 'minor'" },
        { status: 400 }
      );
    }
    if (!note) {
      return NextResponse.json(
        { error: "Opening prompt changed; changeNote is required" },
        { status: 400 }
      );
    }
    if (bump === "major") {
      nextMajor += 1;
      nextMinor = 0;
    } else {
      nextMinor += 1;
    }
  }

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

  const challenge = await prisma.$transaction(async (tx) => {
    if (promptChanged) {
      await tx.challengeVersion.create({
        data: {
          challengeId: existing.id,
          majorVersion: nextMajor,
          minorVersion: nextMinor,
          openingPrompt: body.openingPrompt ?? "",
          changeNote: (body.changeNote as string).trim(),
        },
      });
    }

    if (body.chainMode !== undefined && !["single", "chat", "sampler"].includes(body.chainMode)) {
      throw new Error("chainMode must be single|chat|sampler");
    }

    return tx.challenge.update({
      where: { slug },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.details !== undefined ? { details: body.details } : {}),
        ...(body.type !== undefined ? { type: body.type } : {}),
        ...(body.mode !== undefined ? { mode: body.mode } : {}),
        ...(body.chainMode !== undefined ? { chainMode: body.chainMode } : {}),
        ...(body.openingPrompt !== undefined ? { openingPrompt: body.openingPrompt } : {}),
        ...(promptChanged ? { majorVersion: nextMajor, minorVersion: nextMinor } : {}),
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
        versions: {
          orderBy: [{ majorVersion: "desc" }, { minorVersion: "desc" }],
        },
      },
    });
  });

  return NextResponse.json(challenge);
}

// DELETE /api/challenges/:slug
export async function DELETE(_req: NextRequest, { params }: Params) {
  const denied = adminGate();
  if (denied) return denied;

  const { slug } = await params;
  try {
    await prisma.challenge.delete({ where: { slug } });
  } catch (err) {
    if (isRecordNotFound(err)) {
      return NextResponse.json({ error: "Challenge not found" }, { status: 404 });
    }
    throw err;
  }
  return NextResponse.json({ ok: true });
}
