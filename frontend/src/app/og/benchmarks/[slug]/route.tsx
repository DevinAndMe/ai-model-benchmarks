import { prisma } from "@/lib/db";
import { VIDEOS } from "@/lib/videos";
import { fmtCount, ogImage } from "@/lib/og";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const b = await prisma.benchmark.findUnique({
    where: { slug },
    select: { id: true, title: true, description: true, color: true },
  });
  if (!b) return new Response("Not found", { status: 404 });
  const [challenges, models, answers] = await Promise.all([
    prisma.challenge.count({ where: { benchmarkId: b.id, runs: { some: { status: "completed" } } } }),
    prisma.run.findMany({
      where: { challenge: { benchmarkId: b.id }, status: "completed" },
      select: { model: true },
      distinct: ["model"],
    }),
    prisma.run.count({ where: { challenge: { benchmarkId: b.id }, status: "completed" } }),
  ]);
  const videos = VIDEOS.filter((v) => v.rounds.some((r) => r.benchmark === slug)).length;
  return ogImage({
    kicker: "Benchmark",
    title: b.title,
    subtitle: b.description ?? undefined,
    accent: b.color,
    stats: [
      { label: "Challenges", value: fmtCount(challenges) },
      { label: "Models", value: fmtCount(models.length) },
      { label: "Answers", value: fmtCount(answers) },
      { label: "Videos", value: fmtCount(videos) },
    ],
  });
}
