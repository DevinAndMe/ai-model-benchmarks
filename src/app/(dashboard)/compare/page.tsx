import { prisma } from "@/lib/db";
import { CompareView } from "./CompareView";

export const dynamic = "force-dynamic";

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<{ challenge?: string; runs?: string }>;
}) {
  const sp = await searchParams;

  // Fetch all challenges for the selector
  const challenges = await prisma.challenge.findMany({
    select: { id: true, title: true, slug: true, type: true },
    orderBy: { title: "asc" },
  });

  // If a challenge is specified, fetch its completed runs
  let runs: Array<{
    id: string;
    model: string;
    finalScore: number | null;
    scoreLabel: string | null;
    durationMs: number | null;
    totalInputTokens: number;
    totalOutputTokens: number;
    totalCostUsd: number;
    challengeVersion: number;
    attempts: Array<{
      id: string;
      attemptNumber: number;
      promptSent: string;
      response: string;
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
          attempts: {
            include: { artifacts: true },
            orderBy: { attemptNumber: "asc" },
          },
          artifacts: true,
        },
        orderBy: { finalScore: "desc" },
      });
    }
  }

  // If specific run IDs are provided
  if (sp.runs) {
    const runIds = sp.runs.split(",");
    runs = await prisma.run.findMany({
      where: { id: { in: runIds } },
      include: {
        attempts: {
          include: { artifacts: true },
          orderBy: { attemptNumber: "asc" },
        },
        artifacts: true,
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
      />
    </div>
  );
}
