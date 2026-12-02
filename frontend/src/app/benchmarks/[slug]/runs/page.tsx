import Link from "next/link";
import { prisma } from "@/lib/db";
import { pageMetadata } from "@/lib/seo";
import { ScoreBadge } from "@/components/ScoreBadge";
import { ModelBadge } from "@/components/ModelBadge";
import { StatusBadge } from "@/components/StatusBadge";

// Cached (ISR): see docs/DEPLOY_DETAILS.md, "Caching". `next dev` ignores this and renders
// every request, so the admin instance always reads dev.db fresh.
export const revalidate = 86400;
// No paths at build time: each page renders on its first visit, then is cached.
export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const b = await prisma.benchmark.findUnique({ where: { slug }, select: { title: true } });
  if (!b) return { title: "Benchmark not found" };
  return pageMetadata({
    title: `All ${b.title} answers`,
    description: `Every recorded ${b.title} answer, newest first.`,
    path: `/benchmarks/${slug}/runs`,
    noindex: true,
  });
}

export default async function RunsPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const benchmark = await prisma.benchmark.findUnique({
    where: { slug },
    select: { id: true },
  });

  if (!benchmark) return null;

  const runs = await prisma.run.findMany({
    where: { challenge: { benchmarkId: benchmark.id } },
    take: 100,
    orderBy: { createdAt: "desc" },
    include: {
      challenge: { select: { title: true, slug: true, type: true } },
      _count: { select: { turns: true, artifacts: true } },
    },
  });

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
      <h1 className="text-3xl font-bold mb-8">Runs</h1>

      {runs.length === 0 ? (
        <div className="rounded-lg border border-dashed border-zinc-700 p-12 text-center">
          <p className="text-zinc-500 mb-3">No runs yet.</p>
          <Link
            href={`/benchmarks/${slug}/challenges`}
            className="inline-flex items-center rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-500 transition-colors"
          >
            Go to Challenges
          </Link>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-800 text-left text-zinc-400">
                <th className="pb-3 pr-4 font-medium">Status</th>
                <th className="pb-3 pr-4 font-medium">Challenge</th>
                <th className="pb-3 pr-4 font-medium">Model</th>
                <th className="pb-3 pr-4 font-medium">Score</th>
                <th className="pb-3 pr-4 font-medium">Duration</th>
                <th className="pb-3 pr-4 font-medium">Tokens</th>
                <th className="pb-3 pr-4 font-medium">Turns</th>
                <th className="pb-3 font-medium">Date</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => (
                <tr
                  key={run.id}
                  className="border-b border-zinc-800/50 hover:bg-zinc-900/50 transition-colors"
                >
                  <td className="py-3 pr-4">
                    <StatusBadge status={run.status as "completed"} />
                  </td>
                  <td className="py-3 pr-4">
                    <Link
                      href={`/benchmarks/${slug}/challenges/${run.challenge.slug}`}
                      className="text-blue-400 hover:text-blue-300"
                    >
                      {run.challenge.title}
                    </Link>
                  </td>
                  <td className="py-3 pr-4">
                    <ModelBadge model={run.model} />
                  </td>
                  <td className="py-3 pr-4">
                    <ScoreBadge score={run.finalScore} label={run.scoreLabel} size="sm" />
                  </td>
                  <td className="py-3 pr-4 text-zinc-400">
                    {run.durationMs ? `${(run.durationMs / 1000).toFixed(1)}s` : "\u2014"}
                  </td>
                  <td className="py-3 pr-4 text-zinc-400">
                    {(run.totalInputTokens + run.totalOutputTokens).toLocaleString()}
                  </td>
                  <td className="py-3 pr-4 text-zinc-400">{run._count.turns}</td>
                  <td className="py-3 text-zinc-500">
                    <Link href={`/benchmarks/${slug}/runs/${run.id}`} className="hover:text-zinc-300">
                      {new Date(run.createdAt).toLocaleDateString()}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
