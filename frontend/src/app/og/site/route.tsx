import { prisma } from "@/lib/db";
import { VIDEOS } from "@/lib/videos";
import { fmtCount, ogImage } from "@/lib/og";

export const dynamic = "force-dynamic";

// The site-wide card: home, /videos, /models and any page without its own.
export async function GET() {
  const [challenges, models, answers] = await Promise.all([
    prisma.challenge.count({ where: { runs: { some: { status: "completed" } } } }),
    prisma.run.findMany({ where: { status: "completed" }, select: { model: true }, distinct: ["model"] }),
    prisma.run.count({ where: { status: "completed" } }),
  ]);
  return ogImage({
    kicker: "LLM benchmarks",
    title: "Every model's answer, score and cost",
    subtitle: "The benchmark rounds behind the model-review videos on YouTube",
    stats: [
      { label: "Challenges", value: fmtCount(challenges) },
      { label: "Models", value: fmtCount(models.length) },
      { label: "Answers", value: fmtCount(answers) },
      { label: "Videos", value: fmtCount(VIDEOS.length) },
    ],
  });
}
