import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { isAdminMode } from "@/lib/adminMode";
import { HeadToHeadView, type H2HRun, type H2HVote } from "./HeadToHeadView";

export const dynamic = "force-dynamic";

// Head-to-head Elo judging: two completed runs of this challenge, shown blind
// side by side; pick the better answer (or tie) and standings update live.
// Complements holistic run scores with a pairwise ranking. Admin-only — it
// writes vote rows, and the page is stripped from the public deploy.
export default async function HeadToHeadPage({
  params,
}: {
  params: Promise<{ slug: string; cSlug: string }>;
}) {
  if (!isAdminMode()) notFound();

  const { slug: benchmarkSlug, cSlug } = await params;
  const challenge = await prisma.challenge.findUnique({
    where: { slug: cSlug },
    select: { id: true, title: true, slug: true, chainMode: true },
  });
  if (!challenge) notFound();

  const [runs, votes] = await Promise.all([
    prisma.run.findMany({
      where: { challengeId: challenge.id, status: "completed" },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        model: true,
        createdAt: true,
        challengeVersion: { select: { majorVersion: true, minorVersion: true } },
        turns: {
          orderBy: { turnNumber: "desc" },
          take: 1,
          select: {
            response: true,
            artifacts: { select: { type: true, url: true } },
          },
        },
      },
    }),
    prisma.headToHeadVote.findMany({
      where: { challengeId: challenge.id },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        winner: true,
        runA: { select: { id: true, model: true } },
        runB: { select: { id: true, model: true } },
      },
    }),
  ]);

  const h2hRuns: H2HRun[] = runs
    .filter((r) => r.turns.length > 0)
    .map((r) => ({
      id: r.id,
      model: r.model,
      createdAt: r.createdAt.toISOString(),
      versionLabel: r.challengeVersion
        ? `${r.challengeVersion.majorVersion}.${r.challengeVersion.minorVersion}`
        : null,
      // The final response is what gets judged (multi-turn runs are judged on
      // where the model ended up).
      response: r.turns[0].response,
      imageUrls: r.turns[0].artifacts
        .filter((a) => a.type === "image" && a.url)
        .map((a) => a.url as string),
    }));

  const h2hVotes: H2HVote[] = votes.map((v) => ({
    id: v.id,
    winner: v.winner as "A" | "B" | "tie",
    runAId: v.runA.id,
    modelA: v.runA.model,
    runBId: v.runB.id,
    modelB: v.runB.model,
  }));

  return (
    <HeadToHeadView
      benchmarkSlug={benchmarkSlug}
      challengeId={challenge.id}
      challengeSlug={challenge.slug}
      challengeTitle={challenge.title}
      runs={h2hRuns}
      initialVotes={h2hVotes}
    />
  );
}
