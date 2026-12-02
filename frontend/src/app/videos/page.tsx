import Link from "next/link";
import { prisma } from "@/lib/db";
import { ModelBadge } from "@/components/ModelBadge";
import { VideoCard } from "@/components/VideoCard";
import { CHANNEL_HANDLE, CHANNEL_URL, VIDEOS } from "@/lib/videos";
import { modelPath, videoPath } from "@/lib/urls";
import { pageMetadata } from "@/lib/seo";

// Cached (ISR): see docs/DEPLOY_DETAILS.md, "Caching". `next dev` ignores this and renders
// every request, so the admin instance always reads dev.db fresh.
export const revalidate = 86400;

export const metadata = pageMetadata({
  title: "AI model-review videos and their benchmark rounds",
  description:
    "Every model-review video on the YouTube channel, with the rounds recorded for it: each model's full answer, score, token count and cost.",
  path: "/videos",
});

// The video list, each with the rounds recorded for it. Rounds are shown only
// when they exist in this database: on the public site that means the round
// was published, so a video never links to a page that 404s.
export default async function VideosPage() {
  const [sessions, challenges] = await Promise.all([
    prisma.$queryRaw<Array<{ s: string }>>`
      SELECT DISTINCT arenaSessionId AS s FROM Run
      WHERE arenaSessionId IS NOT NULL AND status = 'completed'`,
    prisma.challenge.findMany({ select: { slug: true, title: true } }),
  ]);
  const live = new Set(sessions.map((r) => r.s));
  const challengeTitle = new Map(challenges.map((c) => [c.slug, c.title]));

  const rows = VIDEOS.map((v) => ({
    video: v,
    rounds: v.rounds.filter((r) => live.has(r.session) && challengeTitle.has(r.challenge)),
  }));
  // Distinct rounds: a long-lived round gets a model added in several videos.
  const linked = new Set(rows.flatMap((r) => r.rounds.map((x) => x.session))).size;

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
      <header className="mb-8">
        <h1 className="text-3xl font-bold">Videos</h1>
        <p className="mt-1 max-w-3xl text-zinc-400">
          {`${rows.length} model-review videos and the ${linked} rounds recorded for them. Each round has every model's full answer, score, token count and cost.`}
        </p>
        {CHANNEL_URL && (
          <a
            href={CHANNEL_URL}
            target="_blank"
            rel="noopener"
            className="mt-2 inline-block text-sm text-blue-400 hover:text-blue-300"
          >
            The channel on YouTube: {CHANNEL_HANDLE}
          </a>
        )}
      </header>

      {/* Cards only: each video's rounds are listed on its own page, which
          kept this page from being 33,000 px tall on a phone. */}
      <ul className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {rows.map(({ video, rounds }) => (
          <li key={video.youtubeId} id={video.youtubeId} className="flex flex-col gap-2">
            <VideoCard video={video} />
            <div className="flex flex-wrap items-center gap-1.5 px-1">
              {[...new Set(video.models.map((m) => m.replace(/:free$/, "")))].map((m) => (
                <Link key={m} href={modelPath(m)}>
                  <ModelBadge model={m} highlighted />
                </Link>
              ))}
              <Link href={videoPath(video)} className="ml-auto text-xs text-blue-400 hover:text-blue-300">
                {rounds.length ? `${rounds.length} round${rounds.length === 1 ? "" : "s"}` : "no public rounds"}
              </Link>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
