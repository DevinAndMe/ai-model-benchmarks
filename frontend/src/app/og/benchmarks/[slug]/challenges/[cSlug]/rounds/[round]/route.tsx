import { prisma } from "@/lib/db";
import { catalogNames } from "@/lib/modelFootprint";
import { pickSession, roundSessionFilter } from "@/lib/rounds";
import { videosForSession } from "@/lib/videos";
import { fmtCount, fmtUsd, ogImage, type OgBar } from "@/lib/og";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ slug: string; cSlug: string; round: string }> }
) {
  const { slug, cSlug, round } = await params;
  const filter = roundSessionFilter(round);
  const c = filter
    ? await prisma.challenge.findUnique({
        where: { slug: cSlug },
        select: { id: true, title: true, benchmark: { select: { slug: true, title: true, color: true } } },
      })
    : null;
  if (!filter || !c || c.benchmark.slug !== slug) return new Response("Not found", { status: 404 });
  const picked = pickSession(
    await prisma.run.findMany({
      where: { challengeId: c.id, status: "completed", arenaSessionId: filter },
      select: { arenaSessionId: true, model: true, finalScore: true, totalCostUsd: true, createdAt: true },
    })
  );
  if (!picked) return new Response("Not found", { status: 404 });
  const { session, runs, startedAt } = picked;

  const scored = runs
    .filter((r) => r.finalScore !== null)
    .sort((a, b) => b.finalScore! - a.finalScore! || a.totalCostUsd - b.totalCostUsd)
    .slice(0, 5);
  const names = await catalogNames(scored.map((r) => r.model));
  const bars: OgBar[] =
    scored.length >= 2
      ? scored.map((r) => ({
          label: names.get(r.model) ?? r.model,
          value: r.finalScore!,
          display: String(Math.round(r.finalScore!)),
        }))
      : [];
  const n = new Set(runs.map((r) => r.model)).size;
  const costs = runs.map((r) => r.totalCostUsd);
  const day = startedAt.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });

  return ogImage({
    kicker: `${c.benchmark.title} round · ${day}`,
    title: c.title,
    subtitle: bars.length ? `${n} models, same prompt. Top scores out of 100:` : `${n} models, same prompt, every answer`,
    accent: c.benchmark.color,
    bars,
    stats: [
      { label: "Models", value: fmtCount(n) },
      { label: "Cheapest answer", value: fmtUsd(Math.min(...costs)) },
      { label: "Priciest answer", value: fmtUsd(Math.max(...costs)) },
      { label: "Videos", value: fmtCount(videosForSession(session).length) },
    ],
  });
}
