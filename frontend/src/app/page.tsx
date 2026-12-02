import { prisma } from "@/lib/db";
import { isAdminMode } from "@/lib/adminMode";
import {
  loadRecentArenaLineups,
  RECENT_LINEUP_HOURS,
  RECENT_LINEUPS,
} from "@/lib/recentArenaLineups";
import { RecentArenaLineups } from "@/components/RecentArenaLineups";
import { loadRecentRoundReviews } from "@/lib/recentRoundReviews";
import { RecentRoundReviews } from "@/components/RecentRoundReviews";
import { HomeBenchmarkGrid, type BenchmarkCard } from "./HomeBenchmarkGrid";
import { challengeListWhere, showEmptyChallenges } from "@/lib/emptyChallenges";
import Link from "next/link";
import { CHANNEL_HANDLE, CHANNEL_URL, VIDEOS } from "@/lib/videos";
import { VideoStrip } from "@/components/VideoStrip";
import { ReviewPaceNotice } from "@/components/ReviewPaceNotice";
import { pageMetadata } from "@/lib/seo";

// Cached (ISR): see docs/DEPLOY_DETAILS.md, "Caching". `next dev` ignores this and renders
// every request, so the admin instance always reads dev.db fresh.
export const revalidate = 86400;

export const metadata = pageMetadata({
  title: "Johanna Benchmarks: AI model answers, scores and costs from YouTube reviews",
  absoluteTitle: true,
  description:
    "Results from Johanna Hendrix's AI model-review videos: coding, vision, writing and more. Every model's full answer, score, token count and cost.",
  path: "/",
});

export default async function HomePage() {
  // Locally: every round from the last RECENT_LINEUP_HOURS, with times. On the
  // public site (read-only arena) the newest RECENT_LINEUPS, dated by day: this
  // page is cached for a day, so "the last 12 hours" would not stay true.
  const admin = isAdminMode();
  const lineups = admin
    ? await loadRecentArenaLineups(RECENT_LINEUPS, { withinHours: RECENT_LINEUP_HOURS })
    : await loadRecentArenaLineups(RECENT_LINEUPS, { datesOnly: true });
  // Admin only: every row opens a Round Review deck, and the decks are not deployed.
  const reviews = isAdminMode()
    ? await loadRecentRoundReviews(undefined, { completedOnly: true })
    : [];

  // Empty challenges (no completed run) are left out of the counts, and a
  // benchmark with none left is left out entirely. See lib/emptyChallenges.ts.
  const challengeWhere = await challengeListWhere();
  const showEmpty = await showEmptyChallenges();
  const allBenchmarks = await prisma.benchmark.findMany({
    include: {
      _count: { select: { challenges: { where: challengeWhere } } },
      challenges: {
        where: challengeWhere,
        include: {
          // All completed answers: the card counts every one, and only the
          // optional "top model" line looks at scores.
          runs: {
            where: { status: "completed" },
            select: { model: true, finalScore: true },
          },
        },
      },
    },
    orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
  });
  const benchmarks = showEmpty
    ? allBenchmarks
    : allBenchmarks.filter((b) => b._count.challenges > 0);

  // Compute stats per benchmark. The top model is still computed here and
  // always sent down — HomeBenchmarkGrid decides whether to show it, and the
  // header comment there explains why the default is "no".
  const cards: BenchmarkCard[] = benchmarks.map((b) => {
    const modelScores: Record<string, number[]> = {};
    const models = new Set<string>();
    let totalRuns = 0;

    for (const challenge of b.challenges) {
      for (const run of challenge.runs) {
        totalRuns++;
        models.add(run.model);
        if (run.finalScore !== null) {
          if (!modelScores[run.model]) modelScores[run.model] = [];
          modelScores[run.model].push(run.finalScore);
        }
      }
    }

    // Find model with highest average. `runCount` rides along so the card can
    // say how thin the average is — a 92 off one scored run and a 92 off twenty
    // are not the same claim, and the card used to render them identically.
    let topModel: BenchmarkCard["topModel"] = null;
    for (const [model, scores] of Object.entries(modelScores)) {
      const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
      if (!topModel || avg > topModel.avgScore) {
        topModel = {
          model,
          avgScore: Math.round(avg * 10) / 10,
          runCount: scores.length,
        };
      }
    }

    return {
      id: b.id,
      slug: b.slug,
      title: b.title,
      description: b.description,
      color: b.color,
      challengeCount: b._count.challenges,
      totalRuns,
      modelsCount: models.size,
      topModel,
    };
  });

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
      <RecentArenaLineups lineups={lineups} tilesForHours={admin ? RECENT_LINEUP_HOURS : undefined} />
      <RecentRoundReviews reviews={reviews} allHref="/reviews" />
      <ReviewPaceNotice />

      {VIDEOS.length > 0 && (
        <section className="mb-10">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="text-lg font-semibold">Latest videos</h2>
            <div className="flex items-baseline gap-4 text-sm">
              {CHANNEL_URL && (
                <a
                  href={CHANNEL_URL}
                  target="_blank"
                  rel="noopener"
                  className="text-zinc-400 hover:text-zinc-200"
                >
                  YouTube {CHANNEL_HANDLE}
                </a>
              )}
              <Link href="/videos" className="text-blue-400 hover:text-blue-300">
                All {VIDEOS.length} videos and their rounds
              </Link>
            </div>
          </div>
          <VideoStrip videos={VIDEOS.slice(0, 4)} />
        </section>
      )}

      <HomeBenchmarkGrid cards={cards} canShowTop={isAdminMode()} />
    </div>
  );
}
