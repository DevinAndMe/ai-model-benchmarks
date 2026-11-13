import Link from "next/link";
import { prisma } from "@/lib/db";
import { ScoreBadge } from "@/components/ScoreBadge";
import { VideoCard } from "@/components/VideoCard";
import { roundHref, videosForModel, videosForSession } from "@/lib/videos";

// A model's public footprint: the videos about it, and every round it answered
// in, newest first, each linking to the round page. Server component.
export async function ModelRounds({ modelId }: { modelId: string }) {
  // The model and its :free twin are the same model on this page.
  const ids = [modelId, `${modelId}:free`];
  const runs = await prisma.run.findMany({
    where: { model: { in: ids }, status: "completed" },
    select: {
      id: true,
      arenaSessionId: true,
      createdAt: true,
      finalScore: true,
      scoreLabel: true,
      challenge: { select: { slug: true, title: true, benchmark: { select: { slug: true, title: true } } } },
    },
    orderBy: { createdAt: "desc" },
  });

  const { about, compared } = videosForModel(modelId);
  if (runs.length === 0 && about.length === 0 && compared.length === 0) return null;

  return (
    <>
      {about.length + compared.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-lg font-semibold">Videos</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[...about, ...compared].map((v) => (
              <VideoCard key={v.youtubeId} video={v} compact />
            ))}
          </div>
        </section>
      )}

      {runs.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-1 text-lg font-semibold">Rounds</h2>
          <p className="mb-3 text-xs text-zinc-500">
            {runs.length} answer{runs.length === 1 ? "" : "s"} in this database. A round opens every
            model&apos;s answer to the same prompt.
          </p>
          <ul className="divide-y divide-zinc-800 rounded-lg border border-zinc-800 bg-zinc-900/40 text-sm">
            {runs.map((r) => {
              const b = r.challenge.benchmark;
              const video = videosForSession(r.arenaSessionId)[0];
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
                  <span className="w-24 shrink-0 text-xs text-zinc-500 tabular-nums">
                    {r.createdAt.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })}
                  </span>
                  <span className="text-xs text-zinc-500">{b.title}</span>
                  <span className="text-zinc-200">{r.challenge.title}</span>
                  {r.finalScore !== null && <ScoreBadge score={r.finalScore} label={r.scoreLabel} size="sm" />}
                  <span className="ml-auto flex items-center gap-3 text-xs">
                    {video && (
                      <a
                        href={`/videos#${video.youtubeId}`}
                        className="text-zinc-400 hover:text-zinc-200"
                        title={video.title}
                      >
                        in a video
                      </a>
                    )}
                    {r.arenaSessionId && (
                      <Link
                        href={roundHref({ benchmark: b.slug, challenge: r.challenge.slug, session: r.arenaSessionId })}
                        className="text-blue-400 hover:text-blue-300"
                      >
                        round
                      </Link>
                    )}
                    <Link href={`/benchmarks/${b.slug}/runs/${r.id}`} className="text-blue-400 hover:text-blue-300">
                      answer
                    </Link>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
