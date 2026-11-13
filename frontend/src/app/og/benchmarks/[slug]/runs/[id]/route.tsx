import { prisma } from "@/lib/db";
import { catalogNames } from "@/lib/modelFootprint";
import { fmtCount, fmtUsd, ogImage } from "@/lib/og";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const run = await prisma.run.findUnique({
    where: { id },
    select: {
      model: true,
      status: true,
      finalScore: true,
      totalCostUsd: true,
      totalOutputTokens: true,
      durationMs: true,
      challenge: { select: { title: true, benchmark: { select: { slug: true, title: true, color: true } } } },
    },
  });
  if (!run || run.status !== "completed" || run.challenge.benchmark.slug !== slug)
    return new Response("Not found", { status: 404 });
  const name = (await catalogNames([run.model])).get(run.model) ?? run.model;
  return ogImage({
    kicker: `${run.challenge.benchmark.title} answer`,
    title: name,
    subtitle: `“${run.challenge.title}”`,
    accent: run.challenge.benchmark.color,
    stats: [
      ...(run.finalScore !== null ? [{ label: "Score out of 100", value: String(Math.round(run.finalScore)) }] : []),
      { label: "Output tokens", value: fmtCount(run.totalOutputTokens) },
      { label: "Cost", value: fmtUsd(run.totalCostUsd) },
      ...(run.durationMs ? [{ label: "Time", value: `${Math.round(run.durationMs / 1000)} s` }] : []),
    ],
  });
}
