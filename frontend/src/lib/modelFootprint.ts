import { cache } from "react";
import { prisma } from "@/lib/db";
import { videosForModel } from "@/lib/videos";
import { modelDisplayName } from "@/lib/seo";

// What a model has on this site, in counts: for its page title and description,
// its link-preview card, and whether the page is worth indexing at all.
// The model and its :free twin count as one, as on the model page.

export type ModelFootprint = {
  answers: number;
  challenges: number;
  /** Benchmark titles, most answers first. */
  benchmarks: string[];
  videoCount: number;
};

export const getModelFootprint = cache(async (id: string): Promise<ModelFootprint> => {
  const runs = await prisma.run.findMany({
    where: { model: { in: [id, `${id}:free`] }, status: "completed" },
    select: { challengeId: true, challenge: { select: { benchmark: { select: { title: true } } } } },
  });
  const perBenchmark = new Map<string, number>();
  for (const r of runs) {
    const t = r.challenge.benchmark.title;
    perBenchmark.set(t, (perBenchmark.get(t) ?? 0) + 1);
  }
  const { about, compared } = videosForModel(id);
  return {
    answers: runs.length,
    challenges: new Set(runs.map((r) => r.challengeId)).size,
    benchmarks: [...perBenchmark].sort((a, b) => b[1] - a[1]).map(([t]) => t),
    videoCount: about.length + compared.length,
  };
});

/** Catalog display names ("GPT-6 Astra") for run model ids; :free maps to the paid twin. */
export async function catalogNames(ids: string[]): Promise<Map<string, string>> {
  const base = [...new Set(ids.map((m) => m.replace(/:free$/, "")))];
  const rows = base.length
    ? await prisma.openRouterModel.findMany({ where: { id: { in: base } }, select: { id: true, name: true } })
    : [];
  const byId = new Map(rows.map((r) => [r.id, r.name]));
  return new Map(ids.map((m) => [m, modelDisplayName(byId.get(m.replace(/:free$/, "")), m)]));
}
