import Link from "next/link";
import { prisma } from "@/lib/db";
import { pageMetadata } from "@/lib/seo";
import { Plus } from "lucide-react";
import { ChallengeList } from "./ChallengeList";
import { AdminOnly } from "@/components/AdminOnly";
import { challengeListWhere } from "@/lib/emptyChallenges";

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
    title: `${b.title} challenges`,
    description: `Every ${b.title} challenge and how many models answered it, with each model's full answer, score and cost.`,
    path: `/benchmarks/${slug}/challenges`,
  });
}

export default async function ChallengesPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const benchmark = await prisma.benchmark.findUnique({
    where: { slug },
    select: { id: true, title: true },
  });

  if (!benchmark) return null;

  const challenges = await prisma.challenge.findMany({
    // Empty challenges are listed only with "Show empty" on (lib/emptyChallenges.ts).
    where: { benchmarkId: benchmark.id, ...(await challengeListWhere()) },
    include: {
      tags: { include: { tag: true } },
      _count: { select: { runs: true } },
      runs: {
        where: { status: "completed", finalScore: { not: null } },
        orderBy: { finalScore: "desc" },
        take: 1,
        select: { model: true, finalScore: true },
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
      <div className="flex items-center justify-between mb-8">
        <h1 className="text-3xl font-bold">Challenges</h1>
        <AdminOnly>
          <Link
            href={`/benchmarks/${slug}/challenges/new`}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 transition-colors"
          >
            <Plus className="h-4 w-4" />
            New Challenge
          </Link>
        </AdminOnly>
      </div>

      <ChallengeList challenges={challenges} benchmarkSlug={slug} />
    </div>
  );
}
