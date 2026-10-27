import { notFound } from "next/navigation";
import { isAutoGraded } from "@/lib/scoring";
import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { isAdminMode } from "@/lib/adminMode";
import {
  safeParseJson,
  LATE_JOINER_WINDOW_MS,
  type DeckStat,
  type ReviewDefect,
  type ReviewRankEntry,
  type ReviewSlide,
} from "@/lib/roundReview";
import { companyOf, type LineupEntry } from "./deckTheme";
import { ReviewDeck } from "./ReviewDeck";
import { deckFontVars } from "./fonts";

export const dynamic = "force-dynamic";

// The Round Review deck, on its own route.
//
// It began life as a layer inside the Arena's review modal and moved here on
// 2026-08-09. The move was asked for on presentation grounds — a light deck
// thrown over the whole viewport is a flash-bang on a dark stream, and a modal
// stacked on a modal is fiddly to drive on camera — but it also deleted two
// bug classes outright, which is worth recording so nobody reintroduces them by
// moving it back:
//
//   • The deck used to render inside the modal backdrop's `onClick={onClose}`,
//     so every click to advance a slide read as a click-outside and closed the
//     whole thing on slide two. Fixed once by making it a sibling; fixed
//     permanently by it not being inside anything.
//   • Escape had to be bound on the capture phase and call `stopPropagation`,
//     with the modal beneath checking `!presenting`, so that one keypress peeled
//     one layer. There are no layers now.
//
// Everything the deck shows comes from here rather than from the Arena's React
// state, which is what makes the URL work on its own: openable in a second tab
// (so the fan-out keeps streaming untouched in the first), bookmarkable for a
// rewatch, and still correct weeks later in the edit.

/** What the entrants were shown, in the word the host would say. */
function inputNounFor(kinds: Set<string>): string {
  if (kinds.has("video")) return "clip";
  if (kinds.has("audio")) return "audio";
  if (kinds.has("image")) return "image";
  return "input";
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const review = await prisma.sessionReview.findUnique({
    where: { id },
    select: { challenge: { select: { title: true } } },
  });
  // Named for the tab strip: on stream the deck lives in its own tab and
  // "Round review" tells you nothing when three of them are open.
  return { title: review ? `Round review — ${review.challenge.title}` : "Round review" };
}

export default async function ReviewDeckPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  // Same gate as the Arena: this spends nothing, but it is an operator surface
  // and it shows private runs. Publishing a viewer-facing version later needs
  // the §4 rule (every run in the session public) applied here first.
  if (!isAdminMode()) notFound();

  const { id } = await params;

  const review = await prisma.sessionReview.findUnique({
    where: { id },
    include: { challenge: { select: { title: true, slug: true, benchmark: { select: { slug: true } } } } },
  });

  if (!review || review.status !== "completed") notFound();

  // The measured numbers. Straight off the Run rows, exactly as in the Arena —
  // the judge's output schema has no field for a duration, a token count or a
  // cost, so there is nothing for it to hallucinate onto a slide (§2.2).
  //
  // Which rows, though, is the part that needs care. A review records the exact
  // runs it covered (`entrantRunIds`), and that is what the deck must draw:
  // re-deriving from the session would show one set of models on a cross-round
  // review's charts and a different set in its ranking. Rows written before that
  // column existed fall back to the session query, which is precisely what they
  // meant at the time.
  const entrantRunIds = safeParseJson<string[]>(review.entrantRunIds, []);
  const RUN_FIELDS = {
    id: true,
    model: true,
    durationMs: true,
    totalCostUsd: true,
    totalInputTokens: true,
    totalOutputTokens: true,
    finalScore: true,
    scoreNotes: true,
    createdAt: true,
    arenaSessionId: true,
    status: true,
    batchId: true,
    artifacts: { select: { type: true, metadata: true } },
  } as const;

  const runs = entrantRunIds.length
    ? await prisma.run.findMany({ where: { id: { in: entrantRunIds } }, select: RUN_FIELDS })
    : await prisma.run.findMany({
        where: { arenaSessionId: review.arenaSessionId, status: "completed" },
        orderBy: { createdAt: "asc" },
        select: RUN_FIELDS,
      });

  if (runs.length === 0) notFound();

  // One row per model — a retry supersedes the original, matching how the Arena
  // collapses columns on restore and how the review route picked its entrants.
  // On the recorded path the ids are already one per model; the order is
  // restored from the id list, because that order is what the blinding letters
  // were assigned against.
  const byModel = new Map<string, (typeof runs)[number]>();
  for (const run of runs) byModel.set(run.model, run);
  const latest = entrantRunIds.length
    ? (entrantRunIds
        .map((id) => runs.find((r) => r.id === id))
        .filter(Boolean) as (typeof runs)[number][])
    : [...byModel.values()];

  // When this round's original fan-out went out. Read off the runs that are
  // actually in the reviewed session — an entrant pulled in from an earlier
  // round (§12) has an older timestamp by definition and would drag the origin
  // backwards, making every real entrant look like a late joiner.
  const ownRunTimes = latest
    .filter((r) => r.arenaSessionId === review.arenaSessionId)
    .map((r) => r.createdAt.getTime());
  const roundStartedAt = ownRunTimes.length ? Math.min(...ownRunTimes) : null;

  const stats: DeckStat[] = latest.map((run) => ({
    model: run.model,
    durationMs: run.durationMs,
    costUsd: run.totalCostUsd,
    inputTokens: run.totalInputTokens,
    outputTokens: run.totalOutputTokens,
    score: run.finalScore,
    scoredBy: run.finalScore == null ? null : isAutoGraded(run.scoreNotes) ? "auto" : "host",
    ranAt: run.createdAt.toISOString(),
    fromEarlierRound: run.arenaSessionId !== review.arenaSessionId,
    joinedLate:
      run.arenaSessionId === review.arenaSessionId &&
      roundStartedAt !== null &&
      run.createdAt.getTime() - roundStartedAt > LATE_JOINER_WINDOW_MS,
    // batchId survives settling, so it is the durable record of HOW a column
    // was bought — batch-poll writes the real billed cost onto the row and
    // leaves the id in place. A queued row is one the poller has not reached.
    viaBatch: run.batchId !== null,
    pending: run.status === "queued",
  }));

  // The judge's own commentary. Both the ranking and the defect list live in
  // `sections`, so parse the column once rather than per prop.
  const sections = safeParseJson<{
    ranking?: ReviewRankEntry[];
    defects?: ReviewDefect[];
  }>(review.sections, {});

  // Whether the host has scored yet. This no longer gates the podium — the
  // judge's ranking shows either way and the slide captions itself — but the
  // count still travels, because "unscored" without a number reads as a broken
  // slide rather than an incomplete one.
  const unscored = latest.filter((r) => r.finalScore == null);
  const allScored = latest.length > 0 && unscored.length === 0;

  // Who the entrants are, for the line-up slide. Read in the Arena's column
  // order, which is the order the audience met them in.
  //
  // A model absent from the catalog (a manual row, a script/… provider) still
  // gets a card with its company inferred from the id and no blurb — losing one
  // description is fine, silently dropping an entrant from the line-up is not.
  const catalog = await prisma.openRouterModel.findMany({
    where: { id: { in: stats.map((s) => s.model) } },
    select: { id: true, name: true, description: true, curatorSummary: true },
  });
  const catalogById = new Map(catalog.map((m) => [m.id, m]));

  const lineup: LineupEntry[] = stats.map((s) => {
    const row = catalogById.get(s.model);
    return {
      model: s.model,
      company: companyOf(s.model, row?.name),
      description: row?.description ?? "",
      curatorSummary: row?.curatorSummary?.trim() || null,
      ranAt: s.ranAt,
      fromEarlierRound: s.fromEarlierRound,
    };
  });

  // What the entrants were shown, for the evidence line on the title slide.
  const inputKinds = new Set<string>();
  for (const artifact of latest.flatMap((r) => r.artifacts)) {
    let isInput = false;
    try {
      isInput = JSON.parse(artifact.metadata ?? "{}").role === "input";
    } catch {
      isInput = false;
    }
    if (isInput) inputKinds.add(artifact.type);
  }

  return (
    <div className={deckFontVars}>
      <ReviewDeck
        slides={safeParseJson<ReviewSlide[]>(review.slides, [])}
        ranking={sections.ranking ?? []}
        defects={sections.defects ?? []}
        blindMap={safeParseJson<Record<string, string>>(review.blindMap, {})}
        stats={stats}
        lineup={lineup}
        hookLine={review.hookLine}
        challengeTitle={review.challenge.title}
        judgeModel={review.judgeModel}
        evidenceMode={review.evidenceMode}
        inputNoun={inputNounFor(inputKinds)}
        operatorNote={review.operatorNote}
        hostScoresPending={!allScored}
        unscoredCount={unscored.length}
        historyCount={review.historyCount}
        arenaHref={`/benchmarks/${review.challenge.benchmark.slug}/challenges/${review.challenge.slug}/arena?session=${encodeURIComponent(review.arenaSessionId)}`}
      />
    </div>
  );
}
