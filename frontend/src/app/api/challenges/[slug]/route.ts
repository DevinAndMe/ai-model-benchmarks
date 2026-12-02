import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { adminGate } from "@/lib/adminGuard";
import { isRecordNotFound, readJson, badRequest } from "@/lib/apiErrors";
import { parseTokenBudget } from "@/lib/tokenBudget";
import { parseReasoningEffort } from "@/lib/reasoningEffort";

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
  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");

  // Validate enum-ish fields up front so a bad value is a clean 400, not a
  // plain Error thrown from inside the transaction (which surfaced as a 500).
  if (body.chainMode !== undefined && !["single", "chat", "sampler"].includes(body.chainMode)) {
    return badRequest("chainMode must be single|chat|sampler");
  }
  if (body.mode !== undefined && !["automatic", "manual", "both"].includes(body.mode)) {
    return badRequest("mode must be automatic|manual|both");
  }
  // Token budgets: an absent field is left alone, null/"" clears it back to the
  // app default, and a number is bounded by the same ceiling the OpenRouter call
  // clamps to — so the form can't promise room the request would take away.
  const budgets: Record<string, number | null> = {};
  for (const field of ["defaultMaxTokens", "reviewMaxTokens"] as const) {
    if (body[field] === undefined) continue;
    const parsed = parseTokenBudget(body[field]);
    if ("error" in parsed) return badRequest(`${field} ${parsed.error}`);
    budgets[field] = parsed.value;
  }
  // Reasoning effort, same absent/clear/set contract as the budgets above — and
  // the same reason it doesn't bump the version: it changes how hard the models
  // think about the question, not what the question was.
  const effortPatch: Record<string, string | null> = {};
  for (const field of ["defaultReasoningEffort", "reviewReasoningEffort"] as const) {
    if (body[field] === undefined) continue;
    const parsed = parseReasoningEffort(body[field]);
    if ("error" in parsed) return badRequest(`${field} ${parsed.error}`);
    effortPatch[field] = parsed.value;
  }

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

    return tx.challenge.update({
      where: { slug },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.details !== undefined ? { details: body.details } : {}),
        ...(body.judgeNotes !== undefined ? { judgeNotes: body.judgeNotes } : {}),
        ...(body.type !== undefined ? { type: body.type } : {}),
        ...(body.mode !== undefined ? { mode: body.mode } : {}),
        ...(body.chainMode !== undefined ? { chainMode: body.chainMode } : {}),
        ...(body.openingPrompt !== undefined ? { openingPrompt: body.openingPrompt } : {}),
        ...(promptChanged ? { majorVersion: nextMajor, minorVersion: nextMinor } : {}),
        ...(body.category !== undefined ? { category: body.category } : {}),
        ...(body.scoringMethod !== undefined ? { scoringMethod: body.scoringMethod } : {}),
        ...(body.maxScore !== undefined ? { maxScore: body.maxScore } : {}),
        ...(body.maxTurns !== undefined ? { maxTurns: body.maxTurns } : {}),
        // Token budgets. Metadata too: they don't change what was asked, only how
        // much room there was to answer it — so no version bump. See the field
        // comments in schema.prisma for why they exist at all.
        ...budgets,
        ...effortPatch,
        // Round Review config. Metadata, like the fields above it: which model
        // judges a fan-out doesn't change what the challenge asked, so it must
        // not bump the version (docs/design/20260808_META_EVALUATION_AND_ROUND_SLIDESHOW.md).
        ...(body.reviewModel !== undefined ? { reviewModel: body.reviewModel } : {}),
        ...(body.autoReview !== undefined ? { autoReview: Boolean(body.autoReview) } : {}),
        // Matrix curation — presentation only, so it doesn't bump the version
        // either. See the field comment in schema.prisma.
        ...(body.hideFromRatings !== undefined
          ? { hideFromRatings: Boolean(body.hideFromRatings) }
          : {}),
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
