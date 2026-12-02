import type { MetadataRoute } from "next";
import { prisma } from "@/lib/db";
import { SITE_URL } from "@/lib/siteUrl";
import { VIDEOS } from "@/lib/videos";
import { modelPath, roundPath, videoPath } from "@/lib/urls";

// Built with the deploy (Vercel's build reads the published Turso snapshot).
// A local `pnpm build` reads dev.db, private rows included, but that build
// never ships: Vercel builds from the deploy repo.
// Cached (ISR): see docs/DEPLOY_DETAILS.md, "Caching". `next dev` ignores this and renders
// every request, so the admin instance always reads dev.db fresh.
export const revalidate = 86400;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [benchmarks, challenges, rounds, modelRows] = await Promise.all([
    prisma.benchmark.findMany({ select: { slug: true, updatedAt: true } }),
    prisma.challenge.findMany({
      where: { runs: { some: { status: "completed" } } },
      select: { slug: true, updatedAt: true, benchmark: { select: { slug: true } } },
    }),
    prisma.$queryRaw<
      Array<{ session: string; challenge: string; benchmark: string; first: string | Date; last: string | Date }>
    >`
      SELECT r.arenaSessionId AS session, c.slug AS challenge, b.slug AS benchmark,
             MIN(r.createdAt) AS first, MAX(r.updatedAt) AS last
      FROM Run r JOIN Challenge c ON c.id = r.challengeId JOIN Benchmark b ON b.id = c.benchmarkId
      WHERE r.arenaSessionId IS NOT NULL AND r.status = 'completed'
      GROUP BY r.arenaSessionId, c.slug, b.slug`,
    // Model pages exist for catalog rows; a run's model id may not be one.
    prisma.$queryRaw<Array<{ id: string; last: string | Date }>>`
      SELECT m.id, MAX(r.updatedAt) AS last FROM OpenRouterModel m
      JOIN Run r ON r.model = m.id OR r.model = m.id || ':free'
      WHERE r.status = 'completed'
      GROUP BY m.id`,
  ]);

  const u = (path: string) => `${SITE_URL}${path}`;
  const asDate = (v: string | Date) => (v instanceof Date ? v : new Date(v));
  // The list pages change when any answer or video does.
  const newestAnswer = new Date(Math.max(0, ...rounds.map((r) => asDate(r.last).getTime())));
  const newestVideo = VIDEOS[0] ? new Date(`${VIDEOS[0].publishedAt}T12:00:00Z`) : newestAnswer;
  const newest = newestVideo > newestAnswer ? newestVideo : newestAnswer;

  return [
    { url: u("/"), lastModified: newest, changeFrequency: "weekly", priority: 1 },
    { url: u("/videos"), lastModified: newestVideo, changeFrequency: "weekly", priority: 0.9 },
    ...VIDEOS.map((v) => ({
      url: u(videoPath(v)),
      lastModified: new Date(`${v.publishedAt}T12:00:00Z`),
      priority: 0.9,
    })),
    { url: u("/models"), lastModified: newestAnswer, changeFrequency: "weekly", priority: 0.6 },
    ...benchmarks.map((b) => ({
      url: u(`/benchmarks/${b.slug}`),
      lastModified: b.updatedAt,
      priority: 0.7,
    })),
    ...challenges.map((c) => ({
      url: u(`/benchmarks/${c.benchmark.slug}/challenges/${c.slug}`),
      lastModified: c.updatedAt,
      priority: 0.7,
    })),
    ...rounds.map((r) => ({
      url: u(roundPath({ ...r, startedAt: asDate(r.first) })),
      lastModified: asDate(r.last),
      priority: 0.8,
    })),
    ...modelRows.map((m) => ({
      url: u(modelPath(m.id)),
      lastModified: asDate(m.last),
      priority: 0.6,
    })),
  ];
}
