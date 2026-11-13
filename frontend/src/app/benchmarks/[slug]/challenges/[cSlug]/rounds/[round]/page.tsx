import { notFound, permanentRedirect } from "next/navigation";
import Link from "next/link";
import { cache } from "react";
import { prisma } from "@/lib/db";
import { Markdown } from "@/components/Markdown";
import { challengeTypeLabel } from "@/lib/types";
import { videosForSession } from "@/lib/videos";
import { VideoCard } from "@/components/VideoCard";
import { RoundEntrants, type RoundEntrant } from "./RoundEntrants";
import { parseRoundSlug, roundPath, roundSlug } from "@/lib/urls";
import { OG_SIZE, pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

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
  const ref = parseRoundSlug(raw);
  if (!ref) return null;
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
      arenaSessionId: "session" in ref ? ref.session : { startsWith: ref.prefix },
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
  if (all.length === 0) return null;
  // Six hex digits have never collided within a challenge; if they ever do,
  // the round with the most answers wins.
  const counts = new Map<string, number>();
  for (const r of all) counts.set(r.arenaSessionId!, (counts.get(r.arenaSessionId!) ?? 0) + 1);
  const session = [...counts].sort((a, b) => b[1] - a[1])[0][0];
  const runs = all.filter((r) => r.arenaSessionId === session);
  const startedAt = runs.reduce((d, r) => (r.createdAt < d ? r.createdAt : d), runs[0].createdAt);
  return { challenge, session, runs, startedAt };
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

export default async function RoundPage({
  params,
  searchParams,
}: Params & { searchParams: Promise<{ v?: string }> }) {
  const { slug, cSlug, round } = await params;
  const { v: fromVideo } = await searchParams;

  const data = await loadRound(cSlug, round);
  if (!data || data.challenge.benchmark.slug !== slug) notFound();
  const { challenge, session: sessionId, runs, startedAt } = data;

  // A full session id, a bare prefix, or a slug whose date moved: send it to
  // the current form, keeping ?v=.
  const canonical = roundPath({ benchmark: slug, challenge: cSlug, session: sessionId, startedAt }, fromVideo);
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

  const first = startedAt;
  // Arriving from a video (?v=): that video first, and its models ringed.
  const allVideos = videosForSession(sessionId);
  const current = allVideos.find((v) => v.youtubeId === fromVideo) ?? null;
  const videos = current ? [current, ...allVideos.filter((v) => v !== current)] : allVideos;
  const highlight = (current?.models ?? []).map((m) => m.replace(/:free$/, ""));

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
          <span>
            Recorded{" "}
            {first.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" })}
          </span>
          <span>
            {entrants.length} model{entrants.length === 1 ? "" : "s"}
          </span>
        </div>
        <h1 className="text-3xl font-bold">{challenge.title}</h1>
        <p className="mt-1 max-w-3xl text-zinc-400">{challenge.description}</p>
      </header>

      {videos.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-1 text-lg font-semibold">
            {videos.length === 1 ? "The video" : `${videos.length} videos`} featuring this round
          </h2>
          {videos.length > 1 && (
            <p className="mb-3 text-xs text-zinc-500">
              Rounds stay open: later videos added their new models to this one.
              {current && " The video you came from is first, and its models are ringed below."}
            </p>
          )}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {videos.slice(0, 6).map((v) => (
              <VideoCard key={v.youtubeId} video={v} compact />
            ))}
          </div>
          {videos.length > 6 && (
            <details className="mt-3">
              <summary className="cursor-pointer select-none text-sm text-blue-400 hover:text-blue-300">
                {videos.length - 6} more video{videos.length - 6 === 1 ? "" : "s"}
              </summary>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {videos.slice(6).map((v) => (
                  <VideoCard key={v.youtubeId} video={v} compact />
                ))}
              </div>
            </details>
          )}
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

      <RoundEntrants
        entrants={entrants}
        highlightModels={highlight}
        benchmarkSlug={slug}
        chainMode={challenge.chainMode === "sampler" || challenge.chainMode === "chat" ? challenge.chainMode : "single"}
      />
    </div>
  );
}
