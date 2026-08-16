import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { adminGate } from "@/lib/adminGuard";
import { readJson, badRequest, isUniqueViolation } from "@/lib/apiErrors";
import { slugify, uniqueSlug } from "@/lib/slug";
import { parseTokenBudget } from "@/lib/tokenBudget";
import { parseReasoningEffort } from "@/lib/reasoningEffort";

// GET /api/challenges — list all challenges
export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const type = searchParams.get("type");
  const category = searchParams.get("category");
  const tag = searchParams.get("tag");
  const benchmarkId = searchParams.get("benchmarkId");

  const challenges = await prisma.challenge.findMany({
    where: {
      ...(benchmarkId ? { benchmarkId } : {}),
      ...(type ? { type } : {}),
      ...(category ? { category } : {}),
      ...(tag ? { tags: { some: { tag: { name: tag } } } } : {}),
    },
    include: {
      benchmark: { select: { id: true, title: true, slug: true, color: true } },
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
          challengeVersion: { select: { majorVersion: true, minorVersion: true } },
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
  const denied = adminGate();
  if (denied) return denied;

  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");

  if (typeof body.title !== "string" || !body.title.trim()) {
    return NextResponse.json({ error: "title is required" }, { status: 400 });
  }

  const slugTaken = async (candidate: string) =>
    (await prisma.challenge.count({ where: { slug: candidate } })) > 0;

  // An explicit slug is the caller's choice, so a clash is a 409. A slug
  // derived from the title just gets a "-2" suffix — two challenges are
  // allowed to share a title.
  let slug: string;
  if (typeof body.slug === "string" && body.slug.trim()) {
    slug = slugify(body.slug);
    if (await slugTaken(slug)) {
      return NextResponse.json(
        { error: `Slug "${slug}" is already taken` },
        { status: 409 }
      );
    }
  } else {
    slug = await uniqueSlug(slugify(body.title), slugTaken);
  }

  if (!body.benchmarkId) {
    return NextResponse.json({ error: "benchmarkId is required" }, { status: 400 });
  }

  const mode: string = body.mode ?? "automatic";
  if (!["automatic", "manual", "both"].includes(mode)) {
    return NextResponse.json({ error: "mode must be automatic|manual|both" }, { status: 400 });
  }
  if (mode !== "manual" && !body.openingPrompt) {
    return NextResponse.json(
      { error: "openingPrompt is required when mode is 'automatic' or 'both'" },
      { status: 400 }
    );
  }

  const chainMode: string = body.chainMode ?? "single";
  if (!["single", "chat", "sampler"].includes(chainMode)) {
    return NextResponse.json(
      { error: "chainMode must be single|chat|sampler" },
      { status: 400 }
    );
  }

  // Default maxTurns per chainMode if the caller didn't specify one explicitly:
  // single → 1, chat → 5, sampler → 50 (the cap is just a safety stop).
  const defaultMaxTurns =
    chainMode === "single" ? 1 : chainMode === "chat" ? 5 : 50;

  // Per-challenge token budgets. Null (or absent) means "use the app default";
  // a challenge that asks for a big structured answer should say so here rather
  // than discover the 8,000-token default mid-recording. See lib/tokenBudget.ts.
  const answerBudget = parseTokenBudget(body.defaultMaxTokens);
  if ("error" in answerBudget) return badRequest(`defaultMaxTokens ${answerBudget.error}`);
  const reviewBudget = parseTokenBudget(body.reviewMaxTokens);
  if ("error" in reviewBudget) return badRequest(`reviewMaxTokens ${reviewBudget.error}`);

  // How hard this challenge asks the models to think. Null means "send nothing,
  // take each provider's default" — the same setting every run in this app used
  // before the field existed. See lib/reasoningEffort.ts.
  const effort = parseReasoningEffort(body.defaultReasoningEffort);
  if ("error" in effort) return badRequest(`defaultReasoningEffort ${effort.error}`);
  // The judge's own rung, independent of the entrants': it is the instrument,
  // not one of the things being measured.
  const reviewEffort = parseReasoningEffort(body.reviewReasoningEffort);
  if ("error" in reviewEffort) return badRequest(`reviewReasoningEffort ${reviewEffort.error}`);

  const tagCreates = body.tags?.length
    ? await Promise.all(
        body.tags.map(async (tagName: string) => {
          const tag = await prisma.tag.upsert({
            where: { name: tagName },
            update: {},
            create: { name: tagName },
          });
          return { tagId: tag.id };
        })
      )
    : null;

  try {
    const challenge = await prisma.challenge.create({
      data: {
        title: body.title,
        slug,
        benchmarkId: body.benchmarkId,
        description: body.description,
        details: body.details ?? null,
        judgeNotes: body.judgeNotes ?? null,
        type: body.type ?? "text",
        category: body.category ?? null,
        mode,
        chainMode,
        openingPrompt: body.openingPrompt ?? null,
        scoringMethod: body.scoringMethod ?? "numeric",
        maxScore: body.maxScore ?? 100,
        maxTurns: body.maxTurns ?? defaultMaxTurns,
        defaultMaxTokens: answerBudget.value,
        reviewMaxTokens: reviewBudget.value,
        defaultReasoningEffort: effort.value,
        reviewReasoningEffort: reviewEffort.value,
        // Initial 1.0 snapshot. Manual-only challenges still get a row so
        // there's a stable handle for "the prompt as authored", even if empty.
        versions: {
          create: {
            majorVersion: 1,
            minorVersion: 0,
            openingPrompt: body.openingPrompt ?? "",
            changeNote: "Initial version",
          },
        },
        ...(tagCreates ? { tags: { create: tagCreates } } : {}),
        ...(Array.isArray(body.artifacts) && body.artifacts.length
          ? {
              artifacts: {
                create: body.artifacts.map((a: {
                  type: string;
                  url?: string | null;
                  label?: string | null;
                  mimeType?: string | null;
                  sizeBytes?: number | null;
                  metadata?: Record<string, unknown> | null;
                }) => ({
                  type: a.type,
                  url: a.url ?? null,
                  label: a.label ?? null,
                  mimeType: a.mimeType ?? null,
                  sizeBytes: a.sizeBytes ?? null,
                  metadata: a.metadata ? JSON.stringify(a.metadata) : null,
                })),
              },
            }
          : {}),
      },
      include: {
        benchmark: { select: { id: true, title: true, slug: true, color: true } },
        tags: { include: { tag: true } },
      },
    });

    return NextResponse.json(challenge, { status: 201 });
  } catch (err) {
    // Two submits racing (double-clicked "Create") can both clear the slug
    // check above, so the DB still gets the last word.
    if (isUniqueViolation(err)) {
      return NextResponse.json(
        { error: `Slug "${slug}" is already taken — try a different title` },
        { status: 409 }
      );
    }
    throw err;
  }
}
