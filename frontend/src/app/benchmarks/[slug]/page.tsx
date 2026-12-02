import { notFound } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { OG_SIZE, pageMetadata } from "@/lib/seo";
import { track, weigh } from "@/lib/perf";
import { FlaskConical, Play, GitCompareArrows, Table2 } from "lucide-react";
import { isAdminMode } from "@/lib/adminMode";
import { loadRecentArenaLineups, RECENT_LINEUP_HOURS, RECENT_LINEUPS } from "@/lib/recentArenaLineups";
import { RecentArenaLineups } from "@/components/RecentArenaLineups";
import { RatingsMatrix, type Cell, type MatrixRow } from "./RatingsMatrix";
import { challengeListWhere } from "@/lib/emptyChallenges";
import { loadBenchmarkRounds } from "@/lib/benchmarkRounds";
import { BenchmarkRounds } from "@/components/BenchmarkRounds";
import { VIDEOS } from "@/lib/videos";
import { VideoStrip } from "@/components/VideoStrip";

// Cached (ISR): see docs/DEPLOY_DETAILS.md, "Caching". `next dev` ignores this and renders
// every request, so the admin instance always reads dev.db fresh.
export const revalidate = 86400;
// No paths at build time: each page renders on its first visit, then is cached.
export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const b = await prisma.benchmark.findUnique({
    where: { slug },
    select: { id: true, title: true, description: true },
  });
  if (!b) return { title: "Benchmark not found" };
  const [challenges, models] = await Promise.all([
    prisma.challenge.count({ where: { benchmarkId: b.id, runs: { some: { status: "completed" } } } }),
    prisma.run.findMany({
      where: { challenge: { benchmarkId: b.id }, status: "completed" },
      select: { model: true },
      distinct: ["model"],
    }),
  ]);
  const path = `/benchmarks/${slug}`;
  return pageMetadata({
    title: `${b.title} benchmark: ${challenges} challenges, ${models.length} AI models`,
    description: `${b.description ?? ""} Every model's full answer, score, token count and cost.`,
    path,
    image: { url: `/og${path}`, ...OG_SIZE, alt: `${b.title} benchmark` },
  });
}

export default async function BenchmarkPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const t = track(`benchmark:${slug}`);
  const challengeWhere = await challengeListWhere();
  const benchmark = await prisma.benchmark.findUnique({
    where: { slug },
    include: {
      challenges: {
        // Empty challenges are not counted (lib/emptyChallenges.ts).
        where: challengeWhere,
        include: {
          // Every completed answer, scored or not: the counts in the header
          // cover all of them, the matrix only the scored ones. `id` is what
          // makes a matrix cell clickable.
          runs: {
            where: { status: "completed" },
            select: { id: true, model: true, finalScore: true, scoreLabel: true },
          },
        },
        // Newest first: the grid leads with the challenges most recently added,
        // because those are the ones a round was just recorded for.
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!benchmark) notFound();
  t.mark("challenges+runs");

  // Same section as the home page, narrowed to this benchmark, and the same
  // split: locally every round from the last RECENT_LINEUP_HOURS (three full
  // rows, the rest as tiles); publicly the newest RECENT_LINEUPS, dated by day,
  // because this page is cached for a day. The rows open the arena, which is
  // read-only on the public site.
  const lineupsAdmin = isAdminMode();
  const lineups = lineupsAdmin
    ? await loadRecentArenaLineups(RECENT_LINEUPS, { benchmarkSlug: slug, withinHours: RECENT_LINEUP_HOURS })
    : await loadRecentArenaLineups(RECENT_LINEUPS, { benchmarkSlug: slug, datesOnly: true });
  t.mark("lineups");

  // Public, and needs no score: most rounds were recorded without one.
  const rounds = await loadBenchmarkRounds(benchmark.id);
  t.mark("rounds");
  const videos = VIDEOS.filter((v) => v.rounds.some((r) => r.benchmark === slug));

  // Every model with a completed answer, and the score matrix over the scored
  // runs only.
  const allModels = new Set<string>();
  const scoreMatrix: Record<string, Record<string, Cell>> = {};
  let totalAnswers = 0;

  for (const challenge of benchmark.challenges) {
    for (const run of challenge.runs) {
      allModels.add(run.model);
      totalAnswers++;
      if (run.finalScore === null) continue;
      if (!scoreMatrix[run.model]) scoreMatrix[run.model] = {};
      // Keep the best score per model per challenge — the cell links to that
      // run, and counts the rest so the tooltip can say "best of N".
      const existing = scoreMatrix[run.model][challenge.id];
      if (!existing || (run.finalScore ?? 0) > existing.score) {
        scoreMatrix[run.model][challenge.id] = {
          runId: run.id,
          score: run.finalScore ?? 0,
          label: run.scoreLabel,
          runCount: (existing?.runCount ?? 0) + 1,
        };
      } else {
        existing.runCount += 1;
      }
    }
  }

  // Which challenges earn a column: those with a scored run. An unscored
  // challenge would only contribute a column of dashes.
  const matrixChallenges = benchmark.challenges
    .filter((c) => !c.hideFromRatings && c.runs.some((r) => r.finalScore !== null))
    .map((c) => ({ id: c.id, slug: c.slug, title: c.title }));

  const matrixRows: MatrixRow[] = Object.keys(scoreMatrix).map((model) => ({
    model,
    cells: scoreMatrix[model],
  }));

  t.done({
    challenges: benchmark.challenges.length,
    runs: totalAnswers,
    rounds: rounds.length,
    models: allModels.size,
    cells: matrixRows.length * matrixChallenges.length,
  });
  weigh(`benchmark:${slug} matrix`, matrixRows);

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
      {/* Header */}
      <div className="mb-8">
        <h1
          className="text-3xl font-bold"
          style={{ color: benchmark.color ?? "rgb(228 228 231)" }}
        >
          {benchmark.title}
        </h1>
        <p className="text-zinc-400 mt-1 max-w-2xl">{benchmark.description}</p>

        {/* Quick stats */}
        <div className="flex items-center gap-6 mt-4">
          <Link
            href={`/benchmarks/${slug}/challenges`}
            className="flex items-center gap-1.5 text-sm text-zinc-400 hover:text-zinc-200 transition-colors"
          >
            <FlaskConical className="h-4 w-4" />
            {benchmark.challenges.length} challenge
            {benchmark.challenges.length !== 1 ? "s" : ""}
          </Link>
          <Link
            href={`/benchmarks/${slug}/runs`}
            className="flex items-center gap-1.5 text-sm text-zinc-400 hover:text-zinc-200 transition-colors"
          >
            <Play className="h-4 w-4" />
            {totalAnswers} answer{totalAnswers !== 1 ? "s" : ""}
          </Link>
          <span className="flex items-center gap-1.5 text-sm text-zinc-400">
            <GitCompareArrows className="h-4 w-4" />
            {allModels.size} model{allModels.size !== 1 ? "s" : ""}
          </span>
          {benchmark.challenges.some((c) => c.chainMode === "composite") && (
            <Link
              href={`/benchmarks/${slug}/scoreboard`}
              className="flex items-center gap-1.5 text-sm text-zinc-400 hover:text-zinc-200 transition-colors"
            >
              <Table2 className="h-4 w-4" />
              Scoreboard
            </Link>
          )}
        </div>
      </div>

      {/* The rounds most recently added to, linking into the arena. */}
      <RecentArenaLineups
        lineups={lineups}
        showBenchmark={false}
        tilesForHours={lineupsAdmin ? RECENT_LINEUP_HOURS : undefined}
      />

      {videos.length > 0 && (
        <section className="mb-10">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="text-lg font-semibold">Videos</h2>
            {videos.length > 4 && (
              <Link href="/videos" className="text-sm text-blue-400 hover:text-blue-300">
                All videos
              </Link>
            )}
          </div>
          <VideoStrip videos={videos.slice(0, 4)} />
        </section>
      )}

      <BenchmarkRounds rounds={rounds} />

      {/* Scores exist for a minority of rounds (scoring is done by hand or by
          the grader, and most rounds were recorded without either), so the
          matrix comes last and only when there is something in it. */}
      {matrixChallenges.length > 0 && (
        <RatingsMatrix
          benchmarkSlug={slug}
          challenges={matrixChallenges}
          rows={matrixRows}
          totalChallenges={benchmark.challenges.length}
        />
      )}
    </div>
  );
}
