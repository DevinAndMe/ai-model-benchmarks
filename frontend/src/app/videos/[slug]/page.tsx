import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { ModelBadge } from "@/components/ModelBadge";
import { ScoreBadge } from "@/components/ScoreBadge";
import {
  CHANNEL_URL,
  findVideo,
  formatDuration,
  isoDuration,
  youtubeThumb,
  youtubeThumbLarge,
  youtubeUrl,
  type Video,
} from "@/lib/videos";
import { modelPath, roundPath, videoPath } from "@/lib/urls";
import { PERSON_ID, absoluteUrl, jsonLd, modelDisplayName, pageMetadata } from "@/lib/seo";

// Cached (ISR): see docs/DEPLOY_DETAILS.md, "Caching". `next dev` ignores this and renders
// every request, so the admin instance always reads dev.db fresh.
export const revalidate = 86400;
// No paths at build time: each page renders on its first visit, then is cached.
export async function generateStaticParams() {
  return [];
}

// One video: the embed, the models it is about, and every public round it was
// recorded from. The rounds come from src/data/videos.json; only those present
// in this database are listed, so nothing here links to a 404.

type Params = { params: Promise<{ slug: string }> };

const baseModel = (id: string) => id.replace(/:free$/, "");

async function modelNames(ids: string[]): Promise<Map<string, string>> {
  const rows = await prisma.openRouterModel.findMany({
    where: { id: { in: [...new Set(ids.map(baseModel))] } },
    select: { id: true, name: true },
  });
  return new Map(rows.map((r) => [r.id, modelDisplayName(r.name, r.id)]));
}

function describe(video: Video, names: Map<string, string>, roundCount: number): string {
  // A model and its :free twin share a display name: list it once.
  const about = [...new Set(video.models.map((m) => names.get(baseModel(m)) ?? modelDisplayName(null, baseModel(m))))];
  const subject = about.length ? about.slice(0, 3).join(", ") : "AI models";
  return roundCount
    ? `${subject} tested in ${roundCount} benchmark round${roundCount === 1 ? "" : "s"}. The video, plus every model's full answer, score, token count and cost from each round.`
    : `${subject}: the video and the models it covers.`;
}

export async function generateMetadata({ params }: Params) {
  const { slug } = await params;
  const video = findVideo(slug);
  if (!video) return { title: "Video not found" };
  const names = await modelNames([...video.models, ...video.comparedModels]);
  return pageMetadata({
    title: video.title,
    description: describe(video, names, video.rounds.length),
    path: videoPath(video),
    // YouTube's own 1280x720 thumbnail: what people already saw on the channel.
    image: { url: youtubeThumbLarge(video.youtubeId), width: 1280, height: 720, alt: video.title },
    ogType: "video.other",
  });
}

export default async function VideoPage({ params }: Params) {
  const { slug } = await params;
  const video = findVideo(slug);
  if (!video) notFound();
  if (slug !== video.slug) permanentRedirect(videoPath(video));

  const sessions = video.rounds.map((r) => r.session);
  const [runs, challenges, benchmarks, names] = await Promise.all([
    sessions.length
      ? prisma.run.findMany({
          where: { arenaSessionId: { in: sessions }, status: "completed" },
          select: { arenaSessionId: true, model: true, finalScore: true, scoreLabel: true },
        })
      : Promise.resolve([]),
    prisma.challenge.findMany({
      where: { slug: { in: [...new Set(video.rounds.map((r) => r.challenge))] } },
      select: { slug: true, title: true },
    }),
    prisma.benchmark.findMany({ select: { slug: true, title: true } }),
    modelNames([...video.models, ...video.comparedModels]),
  ]);
  const challengeTitle = new Map(challenges.map((c) => [c.slug, c.title]));
  const benchmarkTitle = new Map(benchmarks.map((b) => [b.slug, b.title]));
  const subjects = new Set(video.models.map(baseModel));

  const bySession = new Map<string, typeof runs>();
  for (const r of runs) bySession.set(r.arenaSessionId!, [...(bySession.get(r.arenaSessionId!) ?? []), r]);
  const rounds = video.rounds.filter((r) => bySession.has(r.session) && challengeTitle.has(r.challenge));
  const byBenchmark = new Map<string, typeof rounds>();
  for (const r of rounds) byBenchmark.set(r.benchmark, [...(byBenchmark.get(r.benchmark) ?? []), r]);

  const published = new Date(`${video.publishedAt}T12:00:00Z`).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });

  const structured = {
    "@context": "https://schema.org",
    "@type": "VideoObject",
    "@id": `${absoluteUrl(videoPath(video))}#video`,
    name: video.title,
    description: describe(video, names, rounds.length),
    thumbnailUrl: [youtubeThumbLarge(video.youtubeId), youtubeThumb(video.youtubeId)],
    uploadDate: video.publishedAt,
    ...(video.durationSec > 0 ? { duration: isoDuration(video.durationSec) } : {}),
    embedUrl: `https://www.youtube.com/embed/${video.youtubeId}`,
    url: absoluteUrl(videoPath(video)),
    sameAs: youtubeUrl(video.youtubeId),
    inLanguage: "en-US",
    author: { "@id": PERSON_ID },
    publisher: { "@id": PERSON_ID },
    about: [...new Set(video.models.map(baseModel))].map((m) => ({
      "@type": "SoftwareApplication",
      name: names.get(m) ?? modelDisplayName(null, m),
      applicationCategory: "Large language model",
      url: absoluteUrl(modelPath(m)),
    })),
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(structured) }} />
      <nav className="mb-4 text-sm text-zinc-500">
        <Link href="/videos" className="hover:text-zinc-300">
          Videos
        </Link>
      </nav>

      <header className="mb-4">
        <h1 className="text-2xl font-bold sm:text-3xl">{video.title}</h1>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-zinc-500">
          <span>{published}</span>
          {video.durationSec > 0 && <span className="tabular-nums">{formatDuration(video.durationSec)}</span>}
          <a
            href={youtubeUrl(video.youtubeId)}
            target="_blank"
            rel="noopener"
            className="text-blue-400 hover:text-blue-300"
          >
            Watch on YouTube
          </a>
          {CHANNEL_URL && (
            <a href={CHANNEL_URL} target="_blank" rel="noopener" className="text-blue-400 hover:text-blue-300">
              Channel
            </a>
          )}
        </p>
      </header>

      <div className="mb-6 aspect-video w-full overflow-hidden rounded-lg border border-zinc-800 bg-black">
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${video.youtubeId}?rel=0`}
          title={video.title}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          className="h-full w-full"
        />
      </div>

      {(video.models.length > 0 || video.comparedModels.length > 0) && (
        <section className="mb-8">
          <h2 className="mb-2 text-lg font-semibold">Models</h2>
          <div className="flex flex-wrap items-center gap-1.5">
            {video.models.map((m) => (
              <Link key={m} href={modelPath(baseModel(m))}>
                <ModelBadge model={m} highlighted />
              </Link>
            ))}
            {video.comparedModels.length > 0 && <span className="text-xs text-zinc-600">vs.</span>}
            {video.comparedModels.map((m) => (
              <Link key={m} href={modelPath(baseModel(m))}>
                <ModelBadge model={m} />
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="mb-8">
        <h2 className="mb-1 text-lg font-semibold">Rounds from this video</h2>
        {rounds.length === 0 ? (
          <p className="text-sm text-zinc-500">No public rounds for this video.</p>
        ) : (
          <>
            <p className="mb-3 text-xs text-zinc-500">
              {rounds.length} round{rounds.length === 1 ? "" : "s"}. Each opens every model&apos;s answer to the same
              prompt, with this video&apos;s models ringed.
            </p>
            <div className="space-y-4">
              {[...byBenchmark].map(([b, rs]) => (
                <div key={b}>
                  <p className="mb-1 text-xs font-medium uppercase tracking-wide text-zinc-500">
                    {benchmarkTitle.get(b) ?? b}
                  </p>
                  <ul className="divide-y divide-zinc-800 rounded-lg border border-zinc-800 bg-zinc-900/40 text-sm">
                    {rs.map((r) => {
                      const entrants = bySession.get(r.session) ?? [];
                      const mine = entrants.filter((e) => subjects.has(baseModel(e.model)) && e.finalScore !== null);
                      return (
                        <li key={r.session} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
                          <Link href={roundPath(r, video.youtubeId)} className="text-blue-400 hover:text-blue-300">
                            {challengeTitle.get(r.challenge)}
                          </Link>
                          <span className="text-xs text-zinc-500">
                            {new Set(entrants.map((e) => e.model)).size} models
                          </span>
                          <span className="ml-auto flex items-center gap-2">
                            {mine.map((e) => (
                              <ScoreBadge key={e.model} score={e.finalScore} label={e.scoreLabel} size="sm" />
                            ))}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
