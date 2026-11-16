import Link from "next/link";
import { prisma } from "@/lib/db";
import { ScoreBadge } from "@/components/ScoreBadge";
import { VideoStrip } from "@/components/VideoStrip";
import { videosForModel, videosForSession } from "@/lib/videos";
import { roundPath, videoPath } from "@/lib/urls";
import { formatDay } from "@/lib/models";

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
      reasoningEffort: true,
      model: true,
      challenge: { select: { slug: true, title: true, benchmark: { select: { slug: true, title: true } } } },
    },
    orderBy: { createdAt: "desc" },
  });

  // A round's URL carries the day of its first answer from any model, which is
  // not this model's run. Chunked: the libsql adapter caps a query at 999 values.
  const sessions = [...new Set(runs.map((r) => r.arenaSessionId).filter((s): s is string => !!s))];
  const startedAt = new Map<string, Date>();
  for (let i = 0; i < sessions.length; i += 500) {
    const rows = await prisma.run.groupBy({
      by: ["arenaSessionId"],
      where: { arenaSessionId: { in: sessions.slice(i, i + 500) }, status: "completed" },
      _min: { createdAt: true },
    });
    for (const g of rows) if (g.arenaSessionId && g._min.createdAt) startedAt.set(g.arenaSessionId, g._min.createdAt);
  }

  // Rows that would otherwise read the same: one challenge answered several
  // times (several rounds, sampler takes, efforts, the :free twin). Each such
  // row gets what tells it apart.
  const perChallenge = new Map<string, typeof runs>();
  for (const r of runs) {
    const k = r.challenge.slug;
    perChallenge.set(k, [...(perChallenge.get(k) ?? []), r]);
  }
  const takeLabel = new Map<string, string>();
  for (const group of perChallenge.values()) {
    if (group.length < 2) continue;
    const oldestFirst = [...group].reverse();
    oldestFirst.forEach((r, i) => {
      const bits = [`answer ${i + 1} of ${group.length}`];
      if (r.reasoningEffort) bits.push(`effort ${r.reasoningEffort}`);
      if (r.model.endsWith(":free")) bits.push("free tier");
      takeLabel.set(r.id, bits.join(", "));
    });
  }

  const { about, compared } = videosForModel(modelId);
  if (runs.length === 0 && about.length === 0 && compared.length === 0) return null;

  return (
    <>
      {about.length + compared.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-lg font-semibold">Videos</h2>
          <VideoStrip videos={[...about, ...compared]} columns={3} />
        </section>
      )}

      {runs.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-1 text-lg font-semibold">Rounds</h2>
          <p className="mb-3 text-xs text-zinc-500">
            {`${runs.length} answer${runs.length === 1 ? "" : "s"} on this site. `}A round shows every
            model&apos;s answer to the same prompt side by side.
          </p>
          <ul className="divide-y divide-zinc-800 rounded-lg border border-zinc-800 bg-zinc-900/40 text-sm">
            {runs.map((r) => {
              const b = r.challenge.benchmark;
              const video = videosForSession(r.arenaSessionId)[0];
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
                  <span className="w-24 shrink-0 text-xs text-zinc-500 tabular-nums">
                    {formatDay(r.createdAt)}
                  </span>
                  <span className="text-xs text-zinc-500">{b.title}</span>
                  <span className="text-zinc-200">{r.challenge.title}</span>
                  {takeLabel.has(r.id) && <span className="text-xs text-zinc-500">{takeLabel.get(r.id)}</span>}
                  {r.finalScore !== null && <ScoreBadge score={r.finalScore} label={r.scoreLabel} size="sm" />}
                  <span className="ml-auto flex items-center gap-3 text-xs">
                    {video && (
                      <Link
                        href={videoPath(video)}
                        className="text-zinc-400 hover:text-zinc-200"
                        title={video.title}
                      >
                        in a video
                      </Link>
                    )}
                    {r.arenaSessionId && (
                      <Link
                        href={roundPath({
                          benchmark: b.slug,
                          challenge: r.challenge.slug,
                          session: r.arenaSessionId,
                          startedAt: startedAt.get(r.arenaSessionId) ?? r.createdAt,
                        })}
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
