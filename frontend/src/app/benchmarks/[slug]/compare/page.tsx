import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { pageMetadata } from "@/lib/seo";
import { CompareView } from "./CompareView";
import { HAS_RESULTS } from "@/lib/emptyChallenges";
import type { Prisma } from "@/generated/prisma/client";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const b = await prisma.benchmark.findUnique({ where: { slug }, select: { title: true } });
  if (!b) return { title: "Benchmark not found" };
  return pageMetadata({
    title: `Compare ${b.title} answers`,
    description: `Selected ${b.title} answers side by side.`,
    path: `/benchmarks/${slug}/compare`,
    noindex: true,
  });
}

// The summary of each run only. Answers load per card as it scrolls into view
// (GET /api/runs/:id/answer): a coding challenge sent ~4.2 MB of HTML answers
// in one page before this, most of them below the fold. Before that, `include`
// sent whole rows, rawResponse and messages included.
const COMPARE_RUN_SELECT = {
  id: true,
  model: true,
  challengeId: true,
  finalScore: true,
  scoreLabel: true,
  durationMs: true,
  totalInputTokens: true,
  totalOutputTokens: true,
  totalCostUsd: true,
  challenge: { select: { title: true, slug: true } },
  challengeVersion: { select: { majorVersion: true, minorVersion: true } },
} satisfies Prisma.RunSelect;

export default async function ComparePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ challenge?: string; runs?: string }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;

  const benchmark = await prisma.benchmark.findUnique({
    where: { slug },
    select: { id: true },
  });

  if (!benchmark) notFound();

  // Fetch challenges for this benchmark only
  const challenges = await prisma.challenge.findMany({
    // Only challenges with a completed run have anything to compare.
    where: { benchmarkId: benchmark.id, ...HAS_RESULTS },
    select: { id: true, title: true, slug: true, type: true, chainMode: true },
    orderBy: { title: "asc" },
  });

  let runs: Array<{
    id: string;
    model: string;
    challengeId: string;
    challenge: { title: string; slug: string } | null;
    finalScore: number | null;
    scoreLabel: string | null;
    durationMs: number | null;
    totalInputTokens: number;
    totalOutputTokens: number;
    totalCostUsd: number;
    challengeVersion: { majorVersion: number; minorVersion: number } | null;
  }> = [];

  // No selection: open on the challenge with the newest answer rather than on
  // an empty page asking for one.
  let selected = sp.challenge ?? null;
  if (!selected && !sp.runs) {
    const newest = await prisma.run.findFirst({
      where: { status: "completed", challenge: { benchmarkId: benchmark.id } },
      orderBy: { createdAt: "desc" },
      select: { challenge: { select: { slug: true } } },
    });
    selected = newest?.challenge.slug ?? null;
  }

  if (selected) {
    const challenge = await prisma.challenge.findUnique({
      where: { slug: selected },
    });
    if (challenge) {
      runs = await prisma.run.findMany({
        where: { challengeId: challenge.id, status: "completed" },
        select: COMPARE_RUN_SELECT,
        // Unscored runs (finalScore null) sort after scored ones, newest first.
        orderBy: [{ finalScore: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      });
    }
  }

  if (sp.runs) {
    const runIds = sp.runs.split(",");
    // Scope to this benchmark so an arbitrary ?runs= list can't pull in runs
    // from other benchmarks/challenges. Cross-challenge mixing within the
    // benchmark is still possible here, but CompareView warns when it happens.
    runs = await prisma.run.findMany({
      where: { id: { in: runIds }, challenge: { benchmarkId: benchmark.id } },
      select: COMPARE_RUN_SELECT,
      orderBy: { finalScore: "desc" },
    });
  }

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
      <h1 className="text-3xl font-bold mb-8">Compare answers</h1>
      <CompareView
        challenges={challenges}
        initialRuns={runs}
        initialChallenge={selected}
        benchmarkSlug={slug}
      />
    </div>
  );
}
