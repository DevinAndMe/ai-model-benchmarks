import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { adminGate } from "@/lib/adminGuard";
import { readJson, badRequest } from "@/lib/apiErrors";
import { devLog } from "@/lib/devLog";
import { runModel, summarizeRunModelError } from "@/lib/openrouter";
import {
  JUDGE_SYSTEM_PROMPT,
  blindEntrants,
  buildJudgeUserMessage,
  extractJsonObject,
  resolveJudgeModel,
  validateReviewPayload,
  verifyQuotes,
  type ReviewEntrant,
} from "@/lib/roundReview";

// The Round Review — one judge model reads a whole Arena fan-out.
// Design: 20260808_META_EVALUATION_AND_ROUND_SLIDESHOW.md
//
// GET  /api/reviews?arenaSessionId=…  → the latest review for that fan-out
// POST /api/reviews                   → run a new one
//
// Nothing here writes to Run.finalScore. That is the whole point of the
// feature's design and it must stay true: the judge's ranking is a prediction to
// be compared against the human score, not a source for it.

/** Generous ceiling — the deck plus commentary, never a full rewrite of the answers. */
const JUDGE_MAX_TOKENS = 6000;

/** Low but not zero: this is a judgement call, not a retrieval task. */
const JUDGE_TEMPERATURE = 0.4;

export async function GET(req: NextRequest) {
  const arenaSessionId = req.nextUrl.searchParams.get("arenaSessionId");
  if (!arenaSessionId) return badRequest("arenaSessionId is required");

  const review = await prisma.sessionReview.findFirst({
    where: { arenaSessionId },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json(review ?? null);
}

export async function POST(req: NextRequest) {
  const denied = adminGate();
  if (denied) return denied;

  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");

  const { arenaSessionId, judgeModel: judgeOverride } = body as {
    arenaSessionId?: string;
    judgeModel?: string;
  };
  if (!arenaSessionId) return badRequest("arenaSessionId is required");

  // Everything in one fan-out shares a challenge, so the first run settles it.
  // Only completed runs are reviewable: a failed run has an errorMessage, not an
  // answer, and feeding "(no text returned)" to a judge invites it to invent a
  // critique of a model that never spoke.
  const runs = await prisma.run.findMany({
    where: { arenaSessionId, status: "completed" },
    orderBy: { createdAt: "asc" },
    include: {
      turns: { orderBy: { turnNumber: "desc" }, take: 1 },
      artifacts: true,
      challenge: { include: { benchmark: true } },
      challengeVersion: true,
    },
  });

  if (runs.length === 0) {
    return badRequest("No completed runs in that session");
  }

  const challenge = runs[0].challenge;

  // One run per model — a retry supersedes the original, matching how the Arena
  // itself collapses columns on restore.
  const byModel = new Map<string, (typeof runs)[number]>();
  for (const run of runs) byModel.set(run.model, run);
  const latest = [...byModel.values()];

  const entrants: ReviewEntrant[] = latest.map((run) => ({
    runId: run.id,
    model: run.model,
    response: run.turns[0]?.response ?? "",
    images: run.artifacts
      .filter((a) => a.turnId && a.type === "image" && a.url)
      .map((a) => a.url as string),
  }));

  const { blinded, blindMap } = blindEntrants(entrants);

  const judge = resolveJudgeModel(
    judgeOverride?.trim() || challenge.reviewModel,
    challenge.benchmark.reviewModel
  );

  // The prompt the runs actually answered. Reading it off the live challenge
  // would misrepresent an older fan-out whose prompt has since been edited —
  // the version snapshot exists for exactly this.
  const openingPrompt =
    runs[0].challengeVersion?.openingPrompt ?? challenge.openingPrompt ?? "";

  const inputArtifact = latest
    .flatMap((r) => r.artifacts)
    .find((a) => {
      try {
        return JSON.parse(a.metadata ?? "{}").role === "input";
      } catch {
        return false;
      }
    });
  const inputNote = inputArtifact
    ? `They were also shown a ${inputArtifact.type} as input, which you have not been given.`
    : undefined;

  // Can this judge actually see pictures? On an image-generation challenge the
  // outputs *are* the answer, and a text-only judge reviewing them is worthless.
  // Read it off the cached catalog rather than assuming: an unknown model (a
  // manual row, a script/… provider) is treated as text-only, which is the safe
  // direction to be wrong in — the prompt then says so and the judge is told not
  // to comment on what it cannot see.
  const judgeRow = await prisma.openRouterModel.findUnique({
    where: { id: judge },
    select: { inputModalities: true },
  });
  let judgeSeesImages = false;
  try {
    judgeSeesImages = (
      JSON.parse(judgeRow?.inputModalities ?? "[]") as string[]
    ).includes("image");
  } catch {
    judgeSeesImages = false;
  }

  const outputImages = judgeSeesImages
    ? blinded.flatMap((b) => b.images ?? []).map((url) => ({ source: url, mimeType: null }))
    : [];

  const review = await prisma.sessionReview.create({
    data: {
      arenaSessionId,
      challengeId: challenge.id,
      judgeModel: judge,
      status: "running",
      blindMap: JSON.stringify(blindMap),
    },
  });

  const userMessage = buildJudgeUserMessage(
    {
      challengeTitle: challenge.title,
      challengeType: challenge.type,
      openingPrompt,
      inputNote,
    },
    blinded,
    outputImages.length > 0
  );

  devLog.info("reviews", `judging ${entrants.length} entrants with ${judge}`, {
    session: arenaSessionId,
    promptChars: userMessage.length,
  });

  try {
    const result = await runModel({
      model: judge,
      systemPrompt: JUDGE_SYSTEM_PROMPT,
      prompt: userMessage,
      maxTokens: JUDGE_MAX_TOKENS,
      temperature: JUDGE_TEMPERATURE,
      // Only ever non-empty when the catalog says this judge takes images. The
      // clip/frame *input* is never forwarded — the judge reads the prompt and
      // the answers, so it needs no video support of its own.
      ...(outputImages.length ? { inputImages: outputImages } : {}),
    });

    const parsed = validateReviewPayload(extractJsonObject(result.response));

    if (!parsed) {
      // The call succeeded and was paid for; only the shape is wrong. Keep the
      // raw text so the reply is still readable on stream and the prompt can be
      // fixed against a real example.
      devLog.warn("reviews", "judge reply did not validate — keeping raw text", {
        session: arenaSessionId,
      });
      const failed = await prisma.sessionReview.update({
        where: { id: review.id },
        data: {
          status: "failed",
          errorMessage: "The judge's reply was not valid review JSON.",
          rawResponse: result.response,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          costUsd: result.costUsd,
        },
      });
      return NextResponse.json(failed, { status: 200 });
    }

    const { checks, payload } = verifyQuotes(parsed, blinded);

    const { hookLine, slides, ...sections } = payload;

    const completed = await prisma.sessionReview.update({
      where: { id: review.id },
      data: {
        status: "completed",
        hookLine,
        sections: JSON.stringify(sections),
        slides: JSON.stringify(slides),
        quoteChecks: JSON.stringify(checks),
        rawResponse: result.response,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        costUsd: result.costUsd,
      },
    });

    devLog.info("reviews", `review complete in ${result.durationMs}ms`, {
      session: arenaSessionId,
      slides: slides.length,
      badQuotes: checks.filter((c) => !c.found).length,
      costUsd: result.costUsd,
    });

    return NextResponse.json(completed, { status: 201 });
  } catch (error) {
    const errMeta = summarizeRunModelError(error);
    devLog.error("reviews", "judge call failed", error, { session: arenaSessionId });

    const failed = await prisma.sessionReview.update({
      where: { id: review.id },
      data: { status: "failed", errorMessage: errMeta.message },
    });

    return NextResponse.json(
      { ...failed, details: errMeta.message, upstreamStatus: errMeta.status },
      { status: 500 }
    );
  }
}
