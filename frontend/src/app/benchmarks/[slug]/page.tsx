import { notFound } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { ModelBadge } from "@/components/ModelBadge";
import { ScoreBadge } from "@/components/ScoreBadge";
import { FlaskConical, Play, GitCompareArrows } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function BenchmarkPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const benchmark = await prisma.benchmark.findUnique({
    where: { slug },
    include: {
      challenges: {
        include: {
          runs: {
            where: { status: "completed", finalScore: { not: null } },
            select: { model: true, finalScore: true, scoreLabel: true },
          },
          _count: { select: { runs: true } },
        },
        orderBy: { title: "asc" },
      },
    },
  });

  if (!benchmark) notFound();

  // Build the model ratings matrix
  // Collect all models and their scores per challenge
  const allModels = new Set<string>();
  const scoreMatrix: Record<string, Record<string, { score: number; label: string | null }>> = {};

  for (const challenge of benchmark.challenges) {
    for (const run of challenge.runs) {
      allModels.add(run.model);
      if (!scoreMatrix[run.model]) scoreMatrix[run.model] = {};
      // Keep the best score per model per challenge
      const existing = scoreMatrix[run.model][challenge.id];
      if (!existing || (run.finalScore ?? 0) > existing.score) {
        scoreMatrix[run.model][challenge.id] = {
          score: run.finalScore ?? 0,
          label: run.scoreLabel,
        };
      }
    }
  }

  // Compute average per model and sort
  const modelRows = Array.from(allModels).map((model) => {
    const scores = benchmark.challenges.map((c) => scoreMatrix[model]?.[c.id] ?? null);
    const validScores = scores.filter((s) => s !== null);
    const avg =
      validScores.length > 0
        ? validScores.reduce((sum, s) => sum + s.score, 0) / validScores.length
        : 0;
    return { model, scores, avg };
  });

  modelRows.sort((a, b) => b.avg - a.avg);

  const totalRuns = benchmark.challenges.reduce((sum, c) => sum + c._count.runs, 0);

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
        </div>
      </div>

      {/* Model Ratings Table */}
      <section>
        <h2 className="text-xl font-semibold mb-4">Model Ratings</h2>

        {modelRows.length === 0 ? (
          <div className="rounded-lg border border-dashed border-zinc-700 p-12 text-center">
            <p className="text-zinc-500 mb-3">
              No models have been scored yet.
            </p>
            <Link
              href={`/benchmarks/${slug}/challenges`}
              className="inline-flex items-center rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-500 transition-colors"
            >
              View Challenges
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-800 text-left text-zinc-400">
                  <th className="pb-3 pr-4 font-medium sticky left-0 bg-zinc-950 z-10">
                    Model
                  </th>
                  {benchmark.challenges.map((c) => (
                    <th key={c.id} className="pb-3 px-3 font-medium text-center min-w-[100px]">
                      <Link
                        href={`/benchmarks/${slug}/challenges/${c.slug}`}
                        className="hover:text-zinc-200 transition-colors"
                      >
                        {c.title}
                      </Link>
                    </th>
                  ))}
                  <th className="pb-3 pl-3 font-medium text-center border-l border-zinc-700 min-w-[80px]">
                    Average
                  </th>
                </tr>
              </thead>
              <tbody>
                {modelRows.map((row, i) => (
                  <tr
                    key={row.model}
                    className="border-b border-zinc-800/50 hover:bg-zinc-900/50 transition-colors"
                  >
                    <td className="py-3 pr-4 sticky left-0 bg-zinc-950 z-10">
                      <div className="flex items-center gap-2">
                        <span className="text-zinc-600 font-bold w-5 text-right text-xs">
                          {i + 1}
                        </span>
                        <ModelBadge model={row.model} />
                      </div>
                    </td>
                    {row.scores.map((s, j) => (
                      <td key={j} className="py-3 px-3 text-center">
                        {s ? (
                          <ScoreBadge score={s.score} label={s.label} size="sm" />
                        ) : (
                          <span className="text-zinc-700">--</span>
                        )}
                      </td>
                    ))}
                    <td className="py-3 pl-3 text-center border-l border-zinc-700">
                      <ScoreBadge score={Math.round(row.avg * 10) / 10} size="sm" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
