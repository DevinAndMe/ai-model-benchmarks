import Link from "next/link";
import { prisma } from "@/lib/db";
import { ModelBadge } from "@/components/ModelBadge";
import { VideoCard } from "@/components/VideoCard";
import { CHANNEL_HANDLE, CHANNEL_URL, VIDEOS, type Video, type VideoRound } from "@/lib/videos";
import { modelPath, roundPath } from "@/lib/urls";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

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
  const [sessions, challenges, benchmarks] = await Promise.all([
    prisma.$queryRaw<Array<{ s: string }>>`
      SELECT DISTINCT arenaSessionId AS s FROM Run
      WHERE arenaSessionId IS NOT NULL AND status = 'completed'`,
    prisma.challenge.findMany({ select: { slug: true, title: true } }),
    prisma.benchmark.findMany({ select: { slug: true, title: true } }),
  ]);
  const live = new Set(sessions.map((r) => r.s));
  const challengeTitle = new Map(challenges.map((c) => [c.slug, c.title]));
  const benchmarkTitle = new Map(benchmarks.map((b) => [b.slug, b.title]));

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

      <ul className="space-y-6">
        {rows.map(({ video, rounds }) => (
          <li
            key={video.youtubeId}
            id={video.youtubeId}
            className="grid gap-4 rounded-lg border border-zinc-800 bg-zinc-900/30 p-4 md:grid-cols-[320px_1fr]"
          >
            <VideoCard video={video} />
            <VideoRounds video={video} rounds={rounds} challengeTitle={challengeTitle} benchmarkTitle={benchmarkTitle} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function VideoRounds({
  video,
  rounds,
  challengeTitle,
  benchmarkTitle,
}: {
  video: Video;
  rounds: VideoRound[];
  challengeTitle: Map<string, string>;
  benchmarkTitle: Map<string, string>;
}) {
  const byBenchmark = new Map<string, VideoRound[]>();
  for (const r of rounds) byBenchmark.set(r.benchmark, [...(byBenchmark.get(r.benchmark) ?? []), r]);

  return (
    <div className="min-w-0">
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {video.models.map((m) => (
          <Link key={m} href={modelPath(m.replace(/:free$/, ""))}>
            <ModelBadge model={m} highlighted />
          </Link>
        ))}
        {video.comparedModels.length > 0 && <span className="text-xs text-zinc-600">vs.</span>}
        {video.comparedModels.map((m) => (
          <Link key={m} href={modelPath(m.replace(/:free$/, ""))}>
            <ModelBadge model={m} />
          </Link>
        ))}
      </div>
      {rounds.length === 0 ? (
        <p className="text-sm text-zinc-500">No public rounds for this video.</p>
      ) : (
        <div className="space-y-2">
          {[...byBenchmark].map(([b, rs]) => (
            <div key={b}>
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-zinc-500">
                {benchmarkTitle.get(b) ?? b}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {rs.map((r) => (
                  <Link
                    key={r.session}
                    href={roundPath(r, video.youtubeId)}
                    className="rounded-md border border-zinc-700 bg-zinc-800/60 px-2 py-1 text-xs text-zinc-200 hover:border-blue-500/60 hover:text-white"
                  >
                    {challengeTitle.get(r.challenge)}
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
