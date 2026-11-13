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

export const dynamic = "force-dynamic";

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
          runs: {
            where: { status: "completed", finalScore: { not: null } },
            // `id` is what makes a cell clickable — every score in the matrix
            // links back to the run it came from.
            select: { id: true, model: true, finalScore: true, scoreLabel: true },
          },
          _count: { select: { runs: true } },
        },
        // Newest first: the grid leads with the challenges most recently added,
        // because those are the ones a round was just recorded for.
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!benchmark) notFound();
  t.mark("challenges+runs");

  // Same section as the home page, narrowed to this benchmark. Admin-gated at
  // the call site: the arena 404s on the public deploy, so the query that feeds
  // links into it does not run there.
  // Same window and layout as the home page: every round from the last
  // RECENT_LINEUP_HOURS, three full rows, the rest as tiles.
  const lineups = isAdminMode()
    ? await loadRecentArenaLineups(RECENT_LINEUPS, { benchmarkSlug: slug, withinHours: RECENT_LINEUP_HOURS })
    : [];
  t.mark("lineups");

  // Build the model ratings matrix
  // Collect all models and their scores per challenge
  const allModels = new Set<string>();
  const scoreMatrix: Record<string, Record<string, Cell>> = {};

  for (const challenge of benchmark.challenges) {
    for (const run of challenge.runs) {
      allModels.add(run.model);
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

  // Which challenges earn a column. `runs` is already filtered to completed +
  // scored, so a non-empty list means there is something to show; an unrun or
  // unscored challenge would only contribute a column of dashes.
  const matrixChallenges = benchmark.challenges
    .filter((c) => !c.hideFromRatings && c.runs.length > 0)
    .map((c) => ({ id: c.id, slug: c.slug, title: c.title }));

  const matrixRows: MatrixRow[] = Array.from(allModels).map((model) => ({
    model,
    cells: scoreMatrix[model] ?? {},
  }));

  const totalRuns = benchmark.challenges.reduce((sum, c) => sum + c._count.runs, 0);

  t.done({
    challenges: benchmark.challenges.length,
    runs: totalRuns,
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
            {totalRuns} run{totalRuns !== 1 ? "s" : ""}
          </Link>
          <span className="flex items-center gap-1.5 text-sm text-zinc-400">
            <GitCompareArrows className="h-4 w-4" />
            {allModels.size} model{allModels.size !== 1 ? "s" : ""} tested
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

      {/* Above the matrix: the matrix is the standings, these are the rounds
          still being filled in. */}
      <RecentArenaLineups lineups={lineups} showBenchmark={false} tilesForHours={RECENT_LINEUP_HOURS} />

      <RatingsMatrix
        benchmarkSlug={slug}
        challenges={matrixChallenges}
        rows={matrixRows}
      />
    </div>
  );
}
