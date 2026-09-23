import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { isAdminMode } from "@/lib/adminMode";
import { TakesView, type TakesRun } from "./TakesView";

export const dynamic = "force-dynamic";

// Takes: one model per page, its independent takes of a sampler challenge side
// by side (A / B / C). Built for "same prompt, three fresh generations — did the
// model imagine three stories or tell one story three times?". The Arena draws
// the takes (see fillTakes in ArenaView); this page is where they are read.
// Admin-only like the Arena: it can draw missing takes, which spends credits.
export default async function TakesPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; cSlug: string }>;
  searchParams: Promise<{ run?: string }>;
}) {
  if (!isAdminMode()) notFound();

  const { slug: benchmarkSlug, cSlug } = await params;
  const { run: runParam } = await searchParams;

  const challenge = await prisma.challenge.findUnique({
    where: { slug: cSlug },
    select: {
      id: true,
      title: true,
      slug: true,
      chainMode: true,
      maxTurns: true,
      openingPrompt: true,
      majorVersion: true,
      minorVersion: true,
    },
  });
  if (!challenge) notFound();

  const runs = await prisma.run.findMany({
    where: { challengeId: challenge.id, turns: { some: {} } },
    orderBy: [{ model: "asc" }, { createdAt: "desc" }],
    select: {
      id: true,
      model: true,
      createdAt: true,
      reasoningEffort: true,
      totalCostUsd: true,
      challengeVersion: { select: { majorVersion: true, minorVersion: true } },
      turns: {
        orderBy: { turnNumber: "asc" },
        select: {
          id: true,
          turnNumber: true,
          userMessage: true,
          response: true,
          outputTokens: true,
          durationMs: true,
          rawScore: true,
          finishReason: true,
        },
      },
    },
  });

  const takesRuns: TakesRun[] = runs.map((r) => ({
    id: r.id,
    model: r.model,
    createdAt: r.createdAt.toISOString(),
    versionLabel: r.challengeVersion
      ? `${r.challengeVersion.majorVersion}.${r.challengeVersion.minorVersion}`
      : null,
    reasoningEffort: r.reasoningEffort,
    costUsd: r.totalCostUsd,
    prompt: r.turns[0]?.userMessage ?? "",
    takes: r.turns.map((t) => ({
      id: t.id,
      turnNumber: t.turnNumber,
      response: t.response,
      outputTokens: t.outputTokens,
      durationMs: t.durationMs,
      rawScore: t.rawScore,
      finishReason: t.finishReason,
    })),
  }));

  const current = takesRuns.find((r) => r.id === runParam) ?? takesRuns[0] ?? null;

  return (
    <TakesView
      benchmarkSlug={benchmarkSlug}
      challengeSlug={challenge.slug}
      challengeTitle={challenge.title}
      isSampler={challenge.chainMode === "sampler"}
      maxTakes={challenge.maxTurns}
      versionLabel={`${challenge.majorVersion}.${challenge.minorVersion}`}
      runs={takesRuns}
      currentId={current?.id ?? null}
    />
  );
}
