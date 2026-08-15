import Link from "next/link";
import { prisma } from "@/lib/db";
import { ModelBadge } from "@/components/ModelBadge";
import { FlaskConical, Trophy } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const benchmarks = await prisma.benchmark.findMany({
    include: {
      _count: { select: { challenges: true } },
      challenges: {
        include: {
          runs: {
            where: { status: "completed", finalScore: { not: null } },
            select: { model: true, finalScore: true },
          },
        },
      },
    },
    orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
  });

  // Compute stats per benchmark
  const benchmarkCards = benchmarks.map((b) => {
    const modelScores: Record<string, number[]> = {};
    let totalRuns = 0;

    for (const challenge of b.challenges) {
      for (const run of challenge.runs) {
        totalRuns++;
        if (run.finalScore !== null) {
          if (!modelScores[run.model]) modelScores[run.model] = [];
          modelScores[run.model].push(run.finalScore);
        }
      }
    }

    // Find model with highest average
    let topModel: { model: string; avgScore: number } | null = null;
    for (const [model, scores] of Object.entries(modelScores)) {
      const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
      if (!topModel || avg > topModel.avgScore) {
        topModel = { model, avgScore: Math.round(avg * 10) / 10 };
      }
    }

    return {
      ...b,
      totalRuns,
      modelsCount: Object.keys(modelScores).length,
      topModel,
    };
  });

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold">Benchmarks</h1>
        <p className="text-zinc-400 mt-1">
          Compare LLM models across themed challenge bundles
        </p>
      </div>

      {benchmarkCards.length === 0 ? (
        <div className="rounded-lg border border-dashed border-zinc-700 p-12 text-center">
          <p className="text-zinc-500 mb-3">No benchmarks yet.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {benchmarkCards.map((b) => (
            <Link
              key={b.id}
              href={`/benchmarks/${b.slug}`}
              className="group rounded-lg border border-zinc-800 bg-zinc-900/50 p-5 hover:bg-zinc-900 hover:border-zinc-700 transition-all"
            >
              <div className="flex items-start justify-between mb-3">
                <div>
                  <h2
                    className="text-xl font-bold group-hover:brightness-125 transition-all"
                    style={{ color: b.color ?? "rgb(228 228 231)" }}
                  >
                    {b.title}
                  </h2>
                  <p className="text-sm text-zinc-400 mt-1 line-clamp-2">
                    {b.description}
                  </p>
                </div>
                {b.color && (
                  <div
                    className="h-3 w-3 rounded-full flex-shrink-0 mt-1.5"
                    style={{ backgroundColor: b.color }}
                  />
                )}
              </div>

              {/* Stats row */}
              <div className="flex items-center gap-4 text-xs text-zinc-500 mb-3">
                <span className="flex items-center gap-1">
                  <FlaskConical className="h-3.5 w-3.5" />
                  {b._count.challenges} challenge{b._count.challenges !== 1 ? "s" : ""}
                </span>
                <span>
                  {b.totalRuns} run{b.totalRuns !== 1 ? "s" : ""}
                </span>
                {b.modelsCount > 0 && (
                  <span>
                    {b.modelsCount} model{b.modelsCount !== 1 ? "s" : ""}
                  </span>
                )}
              </div>

              {/* Top model */}
              {b.topModel ? (
                <div className="flex items-center gap-2 rounded-md bg-zinc-800/50 border border-zinc-800 px-3 py-2">
                  <Trophy className="h-4 w-4 text-amber-400" />
                  <span className="text-xs text-zinc-400">Top:</span>
                  <ModelBadge model={b.topModel.model} />
                  <span className="text-xs font-medium text-zinc-300 ml-auto">
                    {b.topModel.avgScore} avg
                  </span>
                </div>
              ) : (
                <div className="text-xs text-zinc-600 italic">
                  No scored runs yet
                </div>
              )}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
