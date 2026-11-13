import { prisma } from "@/lib/db";
import { catalogNames } from "@/lib/modelFootprint";
import { videosForChallenge } from "@/lib/videos";
import { fmtCount, ogImage, type OgBar } from "@/lib/og";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string; cSlug: string }> }) {
  const { slug, cSlug } = await params;
  const c = await prisma.challenge.findUnique({
    where: { slug: cSlug },
    select: { id: true, title: true, benchmark: { select: { slug: true, title: true, color: true } } },
  });
  if (!c || c.benchmark.slug !== slug) return new Response("Not found", { status: 404 });
  const runs = await prisma.run.findMany({
    where: { challengeId: c.id, status: "completed" },
    select: { model: true, finalScore: true, totalCostUsd: true, arenaSessionId: true },
  });
  const models = new Set(runs.map((r) => r.model)).size;

  // Best score per model, top five; a tie goes to the cheaper answer.
  const best = new Map<string, { score: number; cost: number }>();
  for (const r of runs) {
    if (r.finalScore === null) continue;
    const b = best.get(r.model);
    if (!b || r.finalScore > b.score || (r.finalScore === b.score && r.totalCostUsd < b.cost))
      best.set(r.model, { score: r.finalScore, cost: r.totalCostUsd });
  }
  const top = [...best].sort((a, b) => b[1].score - a[1].score || a[1].cost - b[1].cost).slice(0, 5);
  const names = await catalogNames(top.map(([m]) => m));
  const bars: OgBar[] =
    top.length >= 2
      ? top.map(([m, b]) => ({ label: names.get(m) ?? m, value: b.score, display: String(Math.round(b.score)) }))
      : [];

  return ogImage({
    kicker: `${c.benchmark.title} challenge`,
    title: c.title,
    subtitle: bars.length ? `${models} models compared. Top scores out of 100:` : `${models} models' answers compared`,
    accent: c.benchmark.color,
    bars,
    stats: [
      { label: "Models", value: fmtCount(models) },
      { label: "Rounds", value: fmtCount(new Set(runs.map((r) => r.arenaSessionId).filter(Boolean)).size) },
      { label: "Answers", value: fmtCount(runs.length) },
      { label: "Videos", value: fmtCount(videosForChallenge(cSlug).length) },
    ],
  });
}
