import { prisma } from "@/lib/db";
import { CompareView } from "./CompareView";
import { HAS_RESULTS } from "@/lib/emptyChallenges";
import type { Prisma } from "@/generated/prisma/client";

export const dynamic = "force-dynamic";

// Exactly the fields CompareView renders. Every run here goes to the browser as
// a client component prop, and `include` used to send whole rows: a turn's
// rawResponse (up to 7.8 MB of base64 on an image run) and messages (the full
// chat history again), for every run in the challenge.
const ARTIFACT_SELECT = {
  id: true,
  type: true,
  label: true,
  url: true,
  content: true,
  mimeType: true,
  metadata: true,
} satisfies Prisma.ArtifactSelect;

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
  turns: {
    select: {
      id: true,
      turnNumber: true,
      userMessage: true,
      response: true,
      durationMs: true,
      artifacts: { select: ARTIFACT_SELECT },
    },
    orderBy: { turnNumber: "asc" },
  },
  artifacts: { select: ARTIFACT_SELECT },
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

  if (!benchmark) return null;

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
    turns: Array<{
      id: string;
      turnNumber: number;
      userMessage: string;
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
