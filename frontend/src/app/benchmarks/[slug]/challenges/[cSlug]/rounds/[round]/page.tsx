import { notFound, permanentRedirect } from "next/navigation";
import Link from "next/link";
import { cache } from "react";
import { prisma } from "@/lib/db";
import { Markdown } from "@/components/Markdown";
import { challengeTypeLabel } from "@/lib/types";
import { videosForSession } from "@/lib/videos";
import { VideoCard } from "@/components/VideoCard";
import type { RoundEntrant } from "./RoundEntrants";
import { RoundEntrantsFromVideo, RoundVideos } from "./FromVideo";
import { formatDay } from "@/lib/models";
import { arenaSessionPath, roundPath, roundSlug } from "@/lib/urls";
import { pickSession, roundSessionFilter } from "@/lib/rounds";
import { OG_SIZE, pageMetadata } from "@/lib/seo";

// Cached (ISR): see docs/DEPLOY_DETAILS.md, "Caching". `next dev` ignores this and renders
// every request, so the admin instance always reads dev.db fresh.
export const revalidate = 86400;
// No paths at build time: each page renders on its first visit, then is cached.
export async function generateStaticParams() {
  return [];
}

// One arena round, read-only: every model that answered this challenge in the
// same fan-out, side by side, with the video it was recorded for. The public
// stand-in for the Arena, which is admin-only and stripped from the deploy.
//
// Only the summary of each entrant is in the page. The answers themselves load
// when a visitor opens one (GET /api/runs/:id/answer): a coding round is two
// dozen HTML pages of ~100 KB each.

type Params = { params: Promise<{ slug: string; cSlug: string; round: string }> };

// The URL names a round by date and id prefix (lib/urls.ts roundSlug). One
// query serves both generateMetadata and the page.
const loadRound = cache(async (cSlug: string, raw: string) => {
  const sessionFilter = roundSessionFilter(raw);
  if (!sessionFilter) return null;
  const challenge = await prisma.challenge.findUnique({
    where: { slug: cSlug },
    select: {
      id: true,
      title: true,
      slug: true,
      description: true,
      type: true,
      chainMode: true,
      openingPrompt: true,
      benchmark: { select: { slug: true, title: true, color: true } },
    },
  });
  if (!challenge) return null;
  const all = await prisma.run.findMany({
    where: {
      challengeId: challenge.id,
      status: "completed",
      arenaSessionId: sessionFilter,
    },
    select: {
      id: true,
      arenaSessionId: true,
      model: true,
      finalScore: true,
      scoreLabel: true,
      totalCostUsd: true,
      totalInputTokens: true,
      totalOutputTokens: true,
      durationMs: true,
      finishReason: true,
      reasoningEffort: true,
      createdAt: true,
      // Generated images only (they carry a turnId); input frames are run-level.
      artifacts: {
        where: { type: "image", turnId: { not: null }, url: { not: null } },
        select: { id: true, url: true },
        take: 4,
      },
      _count: { select: { turns: true } },
    },
  });
  const picked = pickSession(all);
  return picked ? { challenge, ...picked } : null;
});

export async function generateMetadata({ params }: Params) {
  const { slug, cSlug, round } = await params;
  const data = await loadRound(cSlug, round);
  if (!data || data.challenge.benchmark.slug !== slug) return { title: "Round not found" };
  const { challenge, session, runs, startedAt } = data;
  const day = startedAt.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
  const video = videosForSession(session)[0];
  const path = roundPath({ benchmark: slug, challenge: cSlug, session, startedAt });
  const n = new Set(runs.map((r) => r.model)).size;
  return pageMetadata({
    title: `${challenge.title}: ${n} AI models compared (${day})`,
    description: video
      ? `${n} models answered "${challenge.title}" in the round from the video "${video.title}". Every full answer, score, token count and cost.`
      : `${n} models answered "${challenge.title}" in one round on ${day}. Every full answer, score, token count and cost.`,
    path,
    image: { url: `/og${path}`, ...OG_SIZE, alt: `${challenge.title}: ${n} models compared` },
  });
}

export default async function RoundPage({ params }: Params) {
  const { slug, cSlug, round } = await params;

  const data = await loadRound(cSlug, round);
  if (!data || data.challenge.benchmark.slug !== slug) notFound();
  const { challenge, session: sessionId, runs, startedAt } = data;

  // A full session id, a bare prefix, or a slug whose date moved: send it to
  // the current form. (The page is cached for every visitor, so it cannot see
  // ?v=; a redirected visitor loses only the video highlight.)
  const canonical = roundPath({ benchmark: slug, challenge: cSlug, session: sessionId, startedAt });
  if (decodeURIComponent(round).toLowerCase() !== roundSlug(sessionId, startedAt)) permanentRedirect(canonical);

  const entrants: RoundEntrant[] = runs
    .map((r) => ({
      id: r.id,
      model: r.model,
      finalScore: r.finalScore,
      scoreLabel: r.scoreLabel,
      costUsd: r.totalCostUsd,
      inputTokens: r.totalInputTokens,
      outputTokens: r.totalOutputTokens,
      durationMs: r.durationMs,
      finishReason: r.finishReason,
      reasoningEffort: r.reasoningEffort,
      turns: r._count.turns,
      images: r.artifacts.map((a) => a.url!).filter(Boolean),
    }))
    .sort(
      (a, b) =>
        (b.finalScore ?? -1) - (a.finalScore ?? -1) || a.costUsd - b.costUsd
    );

  // Rounds stay open: later videos add models to them, so the first and the
  // latest answer can be months apart, and both dates are shown.
  const latest = runs.reduce((d, r) => (r.createdAt > d ? r.createdAt : d), startedAt);
  const firstDay = formatDay(startedAt, "long");
  const latestDay = formatDay(latest, "long");
  // Arriving from a video (?v=) reorders and rings in the browser (FromVideo.tsx).
  const videos = videosForSession(sessionId);
  const videoModels = Object.fromEntries(videos.map((v) => [v.youtubeId, v.models]));

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
      <nav className="mb-4 text-sm text-zinc-500">
        <Link href={`/benchmarks/${slug}`} className="hover:text-zinc-300">
          {challenge.benchmark.title}
        </Link>
        {" / "}
        <Link href={`/benchmarks/${slug}/challenges/${cSlug}`} className="hover:text-zinc-300">
          {challenge.title}
        </Link>
        {" / round"}
      </nav>

      <header className="mb-6">
        <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
          <span className="rounded bg-zinc-800 px-2 py-0.5 font-medium text-zinc-300">
            {challengeTypeLabel(challenge.type)}
          </span>
          <span>First run {firstDay}</span>
          {latestDay !== firstDay && <span>Latest answer added {latestDay}</span>}
          <span>
            {entrants.length} model{entrants.length === 1 ? "" : "s"}
          </span>
          <Link
            href={arenaSessionPath(slug, cSlug, sessionId)}
            className="text-purple-300 hover:text-purple-200"
            title="The same answers in columns, side by side"
          >
            View side by side
          </Link>
        </div>
        <h1 className="text-3xl font-bold">{challenge.title}</h1>
        <p className="mt-1 max-w-3xl text-zinc-400">{challenge.description}</p>
      </header>

      {videos.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-1 text-lg font-semibold">
            {videos.length === 1 ? "The video" : `${videos.length} videos`} featuring this round
          </h2>
          <RoundVideos
            items={videos.map((v) => ({ youtubeId: v.youtubeId, card: <VideoCard video={v} compact /> }))}
          />
        </section>
      )}

      {challenge.openingPrompt && (
        <details className="mb-8 rounded-lg border border-zinc-800 bg-zinc-900/50">
          <summary className="cursor-pointer select-none px-4 py-3 text-sm font-medium text-zinc-300">
            The prompt every model got
          </summary>
          <div className="border-t border-zinc-800 px-4 py-3 text-sm">
            <Markdown>{challenge.openingPrompt}</Markdown>
          </div>
        </details>
      )}

      <RoundEntrantsFromVideo
        entrants={entrants}
        videoModels={videoModels}
        benchmarkSlug={slug}
        chainMode={challenge.chainMode === "sampler" || challenge.chainMode === "chat" ? challenge.chainMode : "single"}
      />
    </div>
  );
}
