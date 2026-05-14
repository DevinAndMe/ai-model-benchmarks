import { prisma } from "@/lib/db";
import { CompareView } from "./CompareView";

export const dynamic = "force-dynamic";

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

  if (!benchmark) return null;

  // Fetch challenges for this benchmark only
  const challenges = await prisma.challenge.findMany({
    where: { benchmarkId: benchmark.id },
    select: { id: true, title: true, slug: true, type: true, chainMode: true },
    orderBy: { title: "asc" },
  });

  let runs: Array<{
    id: string;
    model: string;
    finalScore: number | null;
    scoreLabel: string | null;
    durationMs: number | null;
    totalInputTokens: number;
    totalOutputTokens: number;
    totalCostUsd: number;
    challengeVersion: { majorVersion: number; minorVersion: number } | null;
    turns: Array<{
      id: string;
      turnNumber: number;
      userMessage: string;
      response: string;
      messages: string | null;
      durationMs: number | null;
      artifacts: Array<{
        id: string;
        type: string;
        label: string | null;
        url: string | null;
        content: string | null;
        mimeType: string | null;
        metadata: string | null;
      }>;
    }>;
    artifacts: Array<{
      id: string;
      type: string;
      label: string | null;
      url: string | null;
      content: string | null;
      mimeType: string | null;
      metadata: string | null;
    }>;
  }> = [];

  if (sp.challenge) {
    const challenge = await prisma.challenge.findUnique({
      where: { slug: sp.challenge },
    });
    if (challenge) {
      runs = await prisma.run.findMany({
        where: { challengeId: challenge.id, status: "completed" },
        include: {
          turns: {
            include: { artifacts: true },
            orderBy: { turnNumber: "asc" },
          },
          artifacts: true,
          challengeVersion: { select: { majorVersion: true, minorVersion: true } },
        },
        orderBy: { finalScore: "desc" },
      });
    }
  }

  if (sp.runs) {
    const runIds = sp.runs.split(",");
    runs = await prisma.run.findMany({
      where: { id: { in: runIds } },
      include: {
        turns: {
          include: { artifacts: true },
          orderBy: { turnNumber: "asc" },
        },
        artifacts: true,
        challengeVersion: { select: { majorVersion: true, minorVersion: true } },
      },
      orderBy: { finalScore: "desc" },
    });
  }

  return (
    <div className="mx-auto max-w-[100rem] px-4 sm:px-6 lg:px-8 py-8">
      <h1 className="text-3xl font-bold mb-8">Compare Models</h1>
      <CompareView
        challenges={challenges}
        initialRuns={runs}
        initialChallenge={sp.challenge ?? null}
        benchmarkSlug={slug}
      />
    </div>
  );
}
