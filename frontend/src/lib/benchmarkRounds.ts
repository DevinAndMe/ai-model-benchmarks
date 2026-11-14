import { prisma } from "@/lib/db";
import { roundPath } from "@/lib/urls";

// Every round (arena session) of one benchmark, for its overview page. Unlike
// lib/recentArenaLineups.ts this links to the public round pages, so it runs on
// the public deploy as well, and it needs no score: most rounds have none.
//
// Sorted by the newest answer in the round, because rounds keep growing as new
// models are added to them. The URL still carries the day of the FIRST answer
// (lib/urls.ts roundSlug), the same `startedAt` the round page computes.

export type BenchmarkRound = {
  session: string;
  href: string;
  challengeSlug: string;
  challengeTitle: string;
  startedAt: Date;
  lastAnswerAt: Date;
  /** Newest answer first. */
  models: string[];
};

export async function loadBenchmarkRounds(benchmarkId: string): Promise<BenchmarkRound[]> {
  const runs = await prisma.run.findMany({
    where: {
      status: "completed",
      arenaSessionId: { not: null },
      challenge: { benchmarkId },
    },
    orderBy: { createdAt: "desc" },
    select: {
      model: true,
      createdAt: true,
      arenaSessionId: true,
      challenge: { select: { slug: true, title: true, benchmark: { select: { slug: true } } } },
    },
  });

  const rounds = new Map<string, BenchmarkRound & { benchmarkSlug: string }>();
  for (const r of runs) {
    const sid = r.arenaSessionId!;
    let ro = rounds.get(sid);
    if (!ro) {
      // Newest-first order: the first run seen is the round's latest answer.
      ro = {
        session: sid,
        href: "",
        challengeSlug: r.challenge.slug,
        challengeTitle: r.challenge.title,
        benchmarkSlug: r.challenge.benchmark.slug,
        startedAt: r.createdAt,
        lastAnswerAt: r.createdAt,
        models: [],
      };
      rounds.set(sid, ro);
    }
    if (r.createdAt < ro.startedAt) ro.startedAt = r.createdAt;
    if (!ro.models.includes(r.model)) ro.models.push(r.model);
  }

  return [...rounds.values()]
    .map(({ benchmarkSlug, ...ro }) => ({
      ...ro,
      href: roundPath({
        benchmark: benchmarkSlug,
        challenge: ro.challengeSlug,
        session: ro.session,
        startedAt: ro.startedAt,
      }),
    }))
    .sort((a, b) => b.lastAnswerAt.getTime() - a.lastAnswerAt.getTime());
}
