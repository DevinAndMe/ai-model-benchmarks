import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { track } from "@/lib/perf";
import { ScoreBadge } from "@/components/ScoreBadge";
import { ModelBadge } from "@/components/ModelBadge";
import { StatusBadge } from "@/components/StatusBadge";
import { ChainBadge } from "@/components/ChainBadge";
import { ArtifactViewer } from "@/components/ArtifactViewer";
import { AdminOnly } from "@/components/AdminOnly";
import { Markdown } from "@/components/Markdown";
import { Zoomable } from "@/components/Zoomable";
import { RunChallengeButton } from "./RunChallengeButton";
import { HideFromRatingsToggle } from "./HideFromRatingsToggle";
import { VersionHistoryButton } from "@/components/VersionHistoryModal";
import { challengeTypeLabel, challengeTypeHint } from "@/lib/types";
import Link from "next/link";
import { formatDay } from "@/lib/models";
import { Upload, Pencil, Film, History, Swords, Layers } from "lucide-react";
import { videosForSession } from "@/lib/videos";
import { arenaSessionPath, roundPath, videoPath } from "@/lib/urls";
import { OG_SIZE, pageMetadata } from "@/lib/seo";

// Cached (ISR): see docs/DEPLOY_DETAILS.md, "Caching". `next dev` ignores this and renders
// every request, so the admin instance always reads dev.db fresh.
export const revalidate = 86400;
// No paths at build time: each page renders on its first visit, then is cached.
export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string; cSlug: string }>;
}) {
  const { slug, cSlug } = await params;
  const c = await prisma.challenge.findUnique({
    where: { slug: cSlug },
    select: { id: true, title: true, description: true, benchmark: { select: { slug: true, title: true } } },
  });
  if (!c || c.benchmark.slug !== slug) return { title: "Challenge not found" };
  const models = await prisma.run.findMany({
    where: { challengeId: c.id, status: "completed" },
    select: { model: true },
    distinct: ["model"],
  });
  const n = models.length;
  const path = `/benchmarks/${slug}/challenges/${cSlug}`;
  return pageMetadata({
    title: n ? `${c.title}: ${n} AI models compared` : c.title,
    description: `${c.benchmark.title} challenge. ${c.description ?? ""} ${n} model${n === 1 ? "" : "s"}' full answers, scores, token counts and costs.`,
    path,
    image: { url: `/og${path}`, ...OG_SIZE, alt: `${c.title}: ${n} models compared` },
  });
}

export default async function ChallengeDetailPage({
  params,
}: {
  params: Promise<{ slug: string; cSlug: string }>;
}) {
  const { slug: benchmarkSlug, cSlug } = await params;
  const t = track(`challenge:${cSlug}`);
  const challenge = await prisma.challenge.findUnique({
    where: { slug: cSlug },
    include: {
      benchmark: { select: { id: true, title: true, slug: true, color: true } },
      tags: { include: { tag: true } },
      artifacts: { orderBy: { createdAt: "asc" } },
      versions: {
        orderBy: [{ majorVersion: "desc" }, { minorVersion: "desc" }],
      },
      runs: {
        include: {
          turns: { select: { id: true, turnNumber: true, rawScore: true } },
          artifacts: { take: 1, select: { id: true, type: true } },
          challengeVersion: {
            select: { id: true, majorVersion: true, minorVersion: true },
          },
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!challenge) notFound();
  t.mark("query");

  const mode = challenge.mode ?? "automatic";
  const canAutomatic = mode === "automatic" || mode === "both";
  const canManual = mode === "manual" || mode === "both";

  // Ranked runs (completed + scored)
  const scoredRuns = challenge.runs
    .filter((r) => r.status === "completed" && r.finalScore !== null)
    .sort((a, b) => (b.finalScore ?? 0) - (a.finalScore ?? 0));

  // Rounds (arena fan-outs) of this challenge, newest first, with the video each
  // was recorded for. Each links to the public round page.
  const roundMap = new Map<string, { session: string; first: Date; last: Date; models: Set<string> }>();
  for (const r of challenge.runs) {
    if (!r.arenaSessionId || r.status !== "completed") continue;
    const ro = roundMap.get(r.arenaSessionId) ?? { session: r.arenaSessionId, first: r.createdAt, last: r.createdAt, models: new Set<string>() };
    ro.models.add(r.model);
    if (r.createdAt < ro.first) ro.first = r.createdAt;
    if (r.createdAt > ro.last) ro.last = r.createdAt;
    roundMap.set(r.arenaSessionId, ro);
  }
  const rounds = [...roundMap.values()].sort((a, b) => b.first.getTime() - a.first.getTime());

  // Run count is the number that moves here: this page renders every run of the
  // challenge, so it grows with the lineup rather than with the suite.
  t.done({
    runs: challenge.runs.length,
    scored: scoredRuns.length,
    versions: challenge.versions.length,
    artifacts: challenge.artifacts.length,
  });

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 mb-6">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span
              className="rounded bg-zinc-800 px-2 py-0.5 text-xs font-medium text-zinc-300"
              title={challengeTypeHint(challenge.type)}
            >
              {challengeTypeLabel(challenge.type)}
            </span>
            <span className="rounded bg-zinc-800 px-2 py-0.5 text-xs font-mono text-zinc-300 uppercase">
              {mode}
            </span>
            <span className="text-sm text-zinc-600">
              {challenge.scoringMethod === "subjective" ? "Subjective" : "Numeric"} scoring
            </span>
            {/* Only when it differs from the app default: a challenge that states
                its own budget is making a claim about the task, and a truncated
                round is the first thing you check it against. */}
            {challenge.defaultMaxTokens != null && (
              <span
                className="rounded bg-zinc-800 px-2 py-0.5 text-xs font-mono text-zinc-400"
                title="Output ceiling per answer (thinking is billed against it too)"
              >
                {challenge.defaultMaxTokens.toLocaleString()} tok
              </span>
            )}
            {/* Same rule as the budget beside it: shown only when the challenge
                pins a rung, because null is the app-wide baseline rather than a
                choice this challenge made. */}
            {challenge.defaultReasoningEffort != null && (
              <span
                className="rounded bg-zinc-800 px-2 py-0.5 text-xs font-mono text-violet-300/90"
                title="Reasoning effort sent to every model that accepts one. Rungs are not comparable across vendors."
              >
                effort {challenge.defaultReasoningEffort}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-bold">{challenge.title}</h1>
            <AdminOnly>
              <HideFromRatingsToggle
                slug={challenge.slug}
                hidden={challenge.hideFromRatings}
              />
            </AdminOnly>
          </div>
          <div className="flex items-center gap-1.5 mt-1.5 text-sm text-zinc-400">
            <span>
              Current version: <span className="font-mono text-zinc-200">{challenge.majorVersion}.{challenge.minorVersion}</span>
            </span>
            <VersionHistoryButton
              versions={challenge.versions.map((v) => ({
                id: v.id,
                majorVersion: v.majorVersion,
                minorVersion: v.minorVersion,
                openingPrompt: v.openingPrompt,
                changeNote: v.changeNote,
                createdAt: v.createdAt.toISOString(),
              }))}
              currentMajor={challenge.majorVersion}
              currentMinor={challenge.minorVersion}
            />
          </div>
          <div className="text-zinc-400 mt-2 max-w-2xl">
            <Markdown>{challenge.description}</Markdown>
          </div>

          {challenge.tags.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-2">
              {challenge.tags.map(({ tag }) => (
                <span
                  key={tag.id}
                  className="rounded-full bg-zinc-800 px-2 py-0.5 text-xs text-zinc-400"
                >
                  {tag.name}
                </span>
              ))}
            </div>
          )}
        </div>

        <AdminOnly>
          <div className="flex flex-col items-end gap-2">
            {canAutomatic && (
              <RunChallengeButton
                challengeId={challenge.id}
                challengeType={challenge.type}
                benchmarkSlug={benchmarkSlug}
                versions={challenge.versions.map((v) => ({
                  id: v.id,
                  majorVersion: v.majorVersion,
                  minorVersion: v.minorVersion,
                  changeNote: v.changeNote,
                }))}
                currentMajor={challenge.majorVersion}
                currentMinor={challenge.minorVersion}
              />
            )}
            {canAutomatic && (
              <Link
                href={`/benchmarks/${benchmarkSlug}/challenges/${challenge.slug}/arena`}
                className="inline-flex w-80 items-center justify-center gap-1.5 rounded-md bg-purple-600 px-4 py-2 text-sm font-medium text-white hover:bg-purple-500 transition-colors"
              >
                <Film className="h-4 w-4" />
                Open Arena (fan-out)
              </Link>
            )}
            {/* Past fan-outs, one click away. The arena has its own History
                link, but reaching it meant opening the arena first — a detour
                through the run screen just to look at rounds already run. */}
            {canAutomatic && (
              <Link
                href={`/benchmarks/${benchmarkSlug}/challenges/${challenge.slug}/arena/history`}
                className="inline-flex w-80 items-center justify-center gap-1.5 rounded-md border border-purple-700/60 bg-purple-950/40 px-4 py-2 text-sm font-medium text-purple-200 hover:bg-purple-900/50 transition-colors"
              >
                <History className="h-4 w-4" />
                Arena history (past fan-outs)
              </Link>
            )}
            {challenge.chainMode === "sampler" && (
              <Link
                href={`/benchmarks/${benchmarkSlug}/challenges/${challenge.slug}/takes`}
                className="inline-flex w-80 items-center justify-center gap-1.5 rounded-md border border-sky-700/60 bg-sky-950/40 px-4 py-2 text-sm font-medium text-sky-200 hover:bg-sky-900/50 transition-colors"
              >
                <Layers className="h-4 w-4" />
                Compare takes (one model per page)
              </Link>
            )}
            {scoredRuns.length >= 2 || challenge.runs.filter((r) => r.status === "completed").length >= 2 ? (
              <Link
                href={`/benchmarks/${benchmarkSlug}/challenges/${challenge.slug}/headtohead`}
                className="inline-flex w-80 items-center justify-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800 px-4 py-2 text-sm font-medium text-zinc-200 hover:bg-zinc-700 transition-colors"
              >
                <Swords className="h-4 w-4" />
                Head-to-head voting (Elo)
              </Link>
            ) : null}
            {canManual && (
              <Link
                href={`/benchmarks/${benchmarkSlug}/challenges/${challenge.slug}/add-result`}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 transition-colors"
              >
                <Upload className="h-4 w-4" />
                Add Manual Result
              </Link>
            )}
            <Link
              href={`/benchmarks/${benchmarkSlug}/challenges/${challenge.slug}/edit`}
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800 px-4 py-2 text-sm font-medium text-zinc-300 hover:bg-zinc-700 transition-colors"
            >
              <Pencil className="h-4 w-4" />
              Edit
            </Link>
          </div>
        </AdminOnly>
      </div>

      {rounds.length > 0 && (
        <section className="mb-8">
          <h2 className="text-lg font-semibold mb-2">Rounds</h2>
          <ul className="divide-y divide-zinc-800 rounded-lg border border-zinc-800 bg-zinc-900/40 text-sm">
            {rounds.map((ro) => {
              const video = videosForSession(ro.session)[0];
              return (
                <li key={ro.session} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
                  <Link
                    href={roundPath({ benchmark: benchmarkSlug, challenge: challenge.slug, session: ro.session, startedAt: ro.first })}
                    className="text-blue-400 hover:text-blue-300"
                  >
                    First run {formatDay(ro.first)}
                  </Link>
                  {formatDay(ro.last) !== formatDay(ro.first) && (
                    <span className="text-xs text-zinc-500">latest answer {formatDay(ro.last)}</span>
                  )}
                  <span className="text-xs text-zinc-500">
                    {ro.models.size} model{ro.models.size === 1 ? "" : "s"}
                  </span>
                  <Link
                    href={arenaSessionPath(benchmarkSlug, challenge.slug, ro.session)}
                    className="text-xs text-purple-300 hover:text-purple-200"
                    title="Every answer in this round in columns, side by side"
                  >
                    side by side
                  </Link>
                  {video && (
                    <Link
                      href={videoPath(video)}
                      className="ml-auto truncate text-xs text-zinc-400 hover:text-zinc-200"
                      title="Recorded for this video"
                    >
                      Video: {video.title}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Details */}
      {challenge.details && (
        <section className="mb-8">
          <h2 className="text-lg font-semibold mb-2">Details</h2>
          <Zoomable label="Details" minZoom={1.9}>
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 text-sm text-zinc-300">
            <Markdown>{challenge.details}</Markdown>
          </div>
          </Zoomable>
        </section>
      )}

      {/* Judge notes — the answer key. Inside AdminOnly, which is a server-side
          conditional in a server component, so on a production build the text is
          never rendered into the HTML at all rather than hidden with CSS. The
          column is additionally stripped by db:publish-snapshot, so it does not
          reach the public deploy's database either. */}
      <AdminOnly>
        {challenge.judgeNotes && (
          <section className="mb-8">
            <h2 className="text-lg font-semibold mb-2">
              Judge notes / answer key
              <span className="ml-2 text-xs font-normal text-amber-500/80">
                never published
              </span>
            </h2>
            <Zoomable label="Judge notes" minZoom={1.9}>
              <div className="rounded-lg border border-amber-900/40 bg-amber-950/10 p-4 text-sm text-zinc-300">
                <Markdown>{challenge.judgeNotes}</Markdown>
              </div>
            </Zoomable>
          </section>
        )}
      </AdminOnly>

      {/* Challenge-level media */}
      {challenge.artifacts.length > 0 && (
        <section className="mb-8">
          <h2 className="text-lg font-semibold mb-3">Media</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {challenge.artifacts.map((artifact) => (
              <ArtifactViewer key={artifact.id} artifact={artifact} />
            ))}
          </div>
        </section>
      )}

      {/* Opening prompt */}
      {challenge.openingPrompt && (
        <section className="mb-8">
          <h2 className="text-lg font-semibold mb-2">Opening prompt</h2>
          {/* minZoom: this panel is already page-width, so fit-to-width alone
              barely enlarges it — force a real jump in text size for viewers. */}
          <Zoomable label="Opening prompt" minZoom={1.9}>
          <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-4 text-sm text-zinc-300">
            <Markdown>{challenge.openingPrompt}</Markdown>
          </div>
          </Zoomable>
        </section>
      )}

      {/* Config */}
      <Zoomable label="Configuration" className="block mb-8">
      <div className="grid grid-cols-3 gap-4">
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3">
          <span className="text-xs text-zinc-500">Chain mode</span>
          <div className="text-lg font-bold capitalize">{challenge.chainMode}</div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3">
          <span className="text-xs text-zinc-500">
            {challenge.chainMode === "sampler" ? "Max samples" : "Max turns"}
          </span>
          <div className="text-lg font-bold">{challenge.maxTurns}</div>
        </div>
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3">
          <span className="text-xs text-zinc-500">Total runs</span>
          <div className="text-lg font-bold">{challenge.runs.length}</div>
        </div>
      </div>
      </Zoomable>

      {/* Leaderboard */}
      {scoredRuns.length > 0 && (
        <section className="mb-8">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold">Leaderboard</h2>
            {scoredRuns.length >= 2 && (
              <Link
                href={`/benchmarks/${benchmarkSlug}/compare?challenge=${challenge.slug}`}
                className="text-sm text-blue-400 hover:text-blue-300"
              >
                Compare all
              </Link>
            )}
          </div>
          <Zoomable label="Leaderboard">
          <div className="space-y-2">
            {scoredRuns.map((run, i) => (
              <Link
                key={run.id}
                href={`/benchmarks/${benchmarkSlug}/runs/${run.id}`}
                className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-900/50 p-3 hover:bg-zinc-900 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <span className="text-lg font-bold text-zinc-500 w-6 text-right">
                    {i + 1}
                  </span>
                  <ModelBadge model={run.model} />
                  <ChainBadge chainMode={challenge.chainMode} count={run.turns.length} />
                  <VersionChip version={run.challengeVersion} />
                </div>
                <div className="flex items-center gap-3">
                  {run.durationMs && (
                    <span className="text-xs text-zinc-500">
                      {(run.durationMs / 1000).toFixed(1)}s
                    </span>
                  )}
                  <ScoreBadge score={run.finalScore} label={run.scoreLabel} size="sm" />
                </div>
              </Link>
            ))}
          </div>
          </Zoomable>
        </section>
      )}

      {/* All runs */}
      <section>
        <h2 className="text-lg font-semibold mb-4">All Runs</h2>
        {challenge.runs.length === 0 ? (
          <div className="rounded-lg border border-dashed border-zinc-700 p-8 text-center text-zinc-500">
            No runs yet.
            {canAutomatic && " Click “Run Challenge” to test a model."}
            {canManual && " Use “Add Manual Result” to record a real-world session."}
          </div>
        ) : (
          <div className="space-y-2">
            {challenge.runs.map((run) => (
              <Link
                key={run.id}
                href={`/benchmarks/${benchmarkSlug}/runs/${run.id}`}
                className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-900/50 p-3 hover:bg-zinc-900 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <StatusBadge status={run.status as "completed"} />
                  <ModelBadge model={run.model} />
                  <span className="text-xs text-zinc-500">
                    {new Date(run.runDate ?? run.createdAt).toLocaleDateString()}
                  </span>
                  {run.provider === "manual" && (
                    <span className="rounded bg-emerald-500/10 border border-emerald-500/30 px-1.5 py-0.5 text-xs text-emerald-400">
                      manual
                    </span>
                  )}
                  <ChainBadge chainMode={challenge.chainMode} count={run.turns.length} />
                  <VersionChip version={run.challengeVersion} />
                </div>
                <div className="flex items-center gap-3">
                  {run.provider !== "manual" && (
                    <span className="text-xs text-zinc-500">
                      {run.totalInputTokens + run.totalOutputTokens} tokens
                    </span>
                  )}
                  <ScoreBadge score={run.finalScore} label={run.scoreLabel} size="sm" />
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function VersionChip({
  version,
}: {
  version: { majorVersion: number; minorVersion: number } | null;
}) {
  if (!version) {
    return (
      <span className="rounded bg-zinc-800/60 px-1.5 py-0.5 text-[10px] font-mono text-zinc-600">
        v?
      </span>
    );
  }
  return (
    <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-mono text-zinc-400">
      v{version.majorVersion}.{version.minorVersion}
    </span>
  );
}
