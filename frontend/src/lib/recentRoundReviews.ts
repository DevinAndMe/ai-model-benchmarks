import { prisma } from "@/lib/db";
import { safeParseJson, unblindProse } from "@/lib/roundReview";
import { shortModel } from "@/app/review/[id]/deckTheme";

// "Recent Round Reviews": the newest judge decks, for the home page section and
// the /reviews page. Admin-only like the decks themselves (/review/<id> 404s on
// the public deploy).
//
// The home page lists finished reviews only (`completedOnly`). /reviews lists
// queued and failed ones too, tagged, as the place to check whether a batch
// review has landed; a queued row links to the round, not to a deck that does
// not exist yet.

export type RoundReviewCard = {
  id: string;
  status: string;
  /** Set only on a completed review. */
  deckHref: string | null;
  /** The Arena round the review judged, restored. */
  roundHref: string;
  challengeTitle: string;
  benchmarkTitle: string;
  benchmarkColor: string | null;
  judgeModel: string;
  /** Preformatted server-side, as in recentArenaLineups.ts. */
  createdLabel: string;
  hookLine: string | null;
  /** The judge's order, best first, on a completed review; otherwise the
      models it was sent, alphabetically. */
  models: string[];
  ranked: boolean;
  costUsd: number;
  errorMessage: string | null;
};

export const RECENT_REVIEWS = 12;

const dateAndTime = (d: Date) =>
  d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export async function loadRecentRoundReviews(
  limit = RECENT_REVIEWS,
  filter: { benchmarkSlug?: string; completedOnly?: boolean } = {}
): Promise<RoundReviewCard[]> {
  const reviews = await prisma.sessionReview.findMany({
    where: {
      ...(filter.benchmarkSlug ? { challenge: { benchmark: { slug: filter.benchmarkSlug } } } : {}),
      ...(filter.completedOnly ? { status: "completed" } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      arenaSessionId: true,
      status: true,
      judgeModel: true,
      createdAt: true,
      hookLine: true,
      sections: true,
      blindMap: true,
      entrantRunIds: true,
      costUsd: true,
      errorMessage: true,
      challenge: {
        select: {
          slug: true,
          title: true,
          benchmark: { select: { slug: true, title: true, color: true } },
        },
      },
    },
  });

  const runIds = reviews.flatMap((r) => safeParseJson<string[]>(r.entrantRunIds, []));
  const runs = await prisma.run.findMany({
    where: { id: { in: [...new Set(runIds)] } },
    select: { id: true, model: true },
  });
  const modelOf = new Map(runs.map((r) => [r.id, r.model]));

  return reviews.map((r) => {
    const sent = safeParseJson<string[]>(r.entrantRunIds, [])
      .map((id) => modelOf.get(id))
      .filter((m): m is string => Boolean(m))
      .sort();

    // The ranking names blinded entrants ("A", "B", …); blindMap turns them
    // back into model ids.
    const blindMap = safeParseJson<Record<string, string>>(r.blindMap, {});
    const ranking = safeParseJson<{ ranking?: { entrant: string }[] }>(r.sections, {}).ranking;
    const rankedModels =
      r.status === "completed" && Array.isArray(ranking)
        ? ranking.map((e) => blindMap[e.entrant]).filter((m): m is string => Boolean(m))
        : [];

    const { benchmark } = r.challenge;
    return {
      id: r.id,
      status: r.status,
      deckHref: r.status === "completed" ? `/review/${r.id}` : null,
      roundHref: `/benchmarks/${benchmark.slug}/challenges/${r.challenge.slug}/arena?session=${r.arenaSessionId}`,
      challengeTitle: r.challenge.title,
      benchmarkTitle: benchmark.title,
      benchmarkColor: benchmark.color,
      judgeModel: r.judgeModel,
      createdLabel: dateAndTime(r.createdAt),
      // Un-blinded here as the deck does: a hook line written blind says
      // "Entrant B", which means nothing next to the model badges.
      hookLine: r.hookLine ? unblindProse(r.hookLine, blindMap, shortModel) : null,
      models: rankedModels.length ? rankedModels : sent,
      ranked: rankedModels.length > 0,
      costUsd: r.costUsd,
      errorMessage: r.errorMessage,
    };
  });
}
