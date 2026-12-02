import { notFound } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { ScoreBadge } from "@/components/ScoreBadge";
import { ModelBadge } from "@/components/ModelBadge";
import { StatusBadge } from "@/components/StatusBadge";
import { ArtifactViewer } from "@/components/ArtifactViewer";
import { SampleGallery, type GalleryImage } from "@/components/SampleGallery";
import { ScoreForm } from "./ScoreForm";
import { TurnsSection } from "./TurnsSection";
import { ContinueChainButtons } from "./ContinueChainButtons";
import { ChainBadge } from "@/components/ChainBadge";
import { AdminOnly } from "@/components/AdminOnly";
import { isAdminMode } from "@/lib/adminMode";
import { videosForSession } from "@/lib/videos";
import { roundPath } from "@/lib/urls";
import { OG_SIZE, modelDisplayName, pageMetadata } from "@/lib/seo";
import { VideoStrip } from "@/components/VideoStrip";
import { Zoomable } from "@/components/Zoomable";
import { storedRunError, usageFromRaw } from "@/lib/openrouter";
import {
  REASONING_EFFORT_DEFAULT_HINT,
  formatReasoningEffort,
  isReasoningEffort,
} from "@/lib/reasoningEffort";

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
  params: Promise<{ slug: string; id: string }>;
}) {
  const { slug, id } = await params;
  const run = await prisma.run.findUnique({
    where: { id },
    select: {
      model: true,
      finalScore: true,
      totalCostUsd: true,
      challenge: { select: { title: true, benchmark: { select: { slug: true } } } },
    },
  });
  if (!run || run.challenge.benchmark.slug !== slug) return { title: "Answer not found" };
  const catalog = await prisma.openRouterModel.findUnique({
    where: { id: run.model.replace(/:free$/, "") },
    select: { name: true },
  });
  const name = modelDisplayName(catalog?.name, run.model);
  const facts = [
    run.finalScore !== null ? `Score ${Math.round(run.finalScore)}/100.` : "",
    run.totalCostUsd > 0 ? `Cost $${run.totalCostUsd < 0.01 ? run.totalCostUsd.toFixed(4) : run.totalCostUsd.toFixed(2)}.` : "",
  ].filter(Boolean).join(" ");
  const path = `/benchmarks/${slug}/runs/${id}`;
  return pageMetadata({
    title: `${name} on "${run.challenge.title}"`,
    description: `${name}'s full answer to the "${run.challenge.title}" challenge, with token counts. ${facts}`,
    path,
    image: { url: `/og${path}`, ...OG_SIZE, alt: `${name} on ${run.challenge.title}` },
    ogType: "article",
  });
}

export default async function RunDetailPage({
  params,
}: {
  params: Promise<{ slug: string; id: string }>;
}) {
  const { slug: benchmarkSlug, id } = await params;
  const run = await prisma.run.findUnique({
    where: { id },
    include: {
      challenge: {
        include: {
          benchmark: { select: { id: true, title: true, slug: true, color: true } },
        },
      },
      challengeVersion: {
        select: { id: true, majorVersion: true, minorVersion: true, changeNote: true },
      },
      // Explicit fields, no rawResponse or messages: the turns go to
      // TurnsSection, a client component, and spreading whole rows sent up to
      // 7.8 MB of base64 per image turn to the browser. Usage comes from the
      // raw payload below, extracted in SQLite.
      turns: {
        select: {
          id: true,
          turnNumber: true,
          userMessage: true,
          response: true,
          inputTokens: true,
          outputTokens: true,
          durationMs: true,
          rawScore: true,
          artifacts: true,
        },
        orderBy: { turnNumber: "asc" },
      },
      artifacts: true,
      tags: { include: { tag: true } },
    },
  });

  if (!run || run.challenge.benchmark.slug !== benchmarkSlug) notFound();
  const modelName = modelDisplayName(
    (await prisma.openRouterModel.findUnique({ where: { id: run.model.replace(/:free$/, "") }, select: { name: true } }))?.name,
    run.model
  );

  // Only `usage` is read out of each turn's raw completion, so only `usage`
  // leaves the database. json_valid guards rows whose payload is not JSON.
  const usageRows = await prisma.$queryRaw<Array<{ id: string; usage: string | null }>>`
    SELECT id,
           CASE WHEN json_valid(rawResponse) THEN json_extract(rawResponse, '$.usage') END AS usage
    FROM Turn WHERE runId = ${id}`;
  const usageByTurn = new Map(usageRows.map((r) => [r.id, r.usage]));

  const isFailed = run.status === "failed";

  // Reasoning / cached token counts aren't stored as columns — derive them from
  // each turn's persisted raw completion so they show for historical runs too.
  const turnUsages = run.turns.map((t) => {
    const usage = usageByTurn.get(t.id);
    let parsed: unknown = undefined;
    try {
      parsed = usage ? JSON.parse(usage) : undefined;
    } catch {
      parsed = undefined;
    }
    return usageFromRaw({ usage: parsed });
  });
  const totalReasoningTokens = turnUsages.reduce((a, u) => a + u.reasoningTokens, 0);
  const totalCachedTokens = turnUsages.reduce((a, u) => a + u.cachedInputTokens, 0);
  const turnsWithUsage = run.turns.map((t, i) => ({ ...t, usage: turnUsages[i] }));

  // Every image the model produced, flattened across turns, for the contact
  // sheet at the top. Generated artifacts are linked to BOTH the run and the
  // turn that made them, so the "Attachments" section below deliberately keeps
  // only the run-level ones (input frames, manual uploads) — otherwise the same
  // images would render twice on the page.
  const galleryImages: GalleryImage[] = run.turns.flatMap((turn) => {
    const images = turn.artifacts.filter((a) => a.type === "image" && a.url);
    return images.map((a, i) => ({
      artifactId: a.id,
      url: a.url as string,
      turnId: turn.id,
      turnNumber: turn.turnNumber,
      indexInTurn: i + 1,
      totalInTurn: images.length,
      rawScore: turn.rawScore,
    }));
  });
  // One image is no harder to read inside its own turn card — the gallery earns
  // its space once there's a set to compare.
  const showGallery = galleryImages.length >= 2;
  const runLevelArtifacts = run.artifacts.filter((a) => a.turnId === null);
  const agent = agentRunMeta(run.externalMeta);
  const roundVideos = videosForSession(run.arenaSessionId);
  // The round link carries the day of the round's first answer.
  const roundStart = run.arenaSessionId
    ? (
        await prisma.run.aggregate({
          where: { arenaSessionId: run.arenaSessionId, challengeId: run.challengeId, status: "completed" },
          _min: { createdAt: true },
        })
      )._min.createdAt
    : null;

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
      {/* Header */}
      <div className="mb-6">
        <div className="flex items-center gap-2 text-sm text-zinc-400 mb-1">
          <Link href={`/benchmarks/${benchmarkSlug}/challenges`} className="hover:text-zinc-300">
            Challenges
          </Link>
          <span>/</span>
          <Link
            href={`/benchmarks/${benchmarkSlug}/challenges/${run.challenge.slug}`}
            className="hover:text-zinc-300"
          >
            {run.challenge.title}
          </Link>
          <span>/</span>
          <span className="text-zinc-500">Answer</span>
        </div>

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold">
              {modelName} on {run.challenge.title}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <ModelBadge model={run.model} />
              <ChainBadge chainMode={run.challenge.chainMode} count={run.turns.length} />
              {run.status !== "completed" && <StatusBadge status={run.status as "completed"} />}
            </div>
          </div>
          {!isFailed && (
            <ScoreBadge score={run.finalScore} label={run.scoreLabel} size="lg" />
          )}
        </div>
        {run.arenaSessionId && !isFailed && (
          <Link
            href={roundPath({
              benchmark: benchmarkSlug,
              challenge: run.challenge.slug,
              session: run.arenaSessionId,
              startedAt: roundStart ?? run.createdAt,
            })}
            className="mt-2 inline-block text-sm text-blue-400 hover:text-blue-300"
          >
            Every model&apos;s answer from this round
          </Link>
        )}
      </div>

      {roundVideos.length > 0 && (
        <section className="mb-6">
          <h2 className="mb-2 text-sm font-semibold text-zinc-400">
            Recorded for {roundVideos.length === 1 ? "this video" : "these videos"}
          </h2>
          <VideoStrip videos={roundVideos} />
        </section>
      )}

      {isFailed && (
        <div className="mb-6 rounded-lg border border-red-500/30 bg-red-500/5 p-4">
          <div className="text-sm font-semibold text-red-300 mb-1">Run failed</div>
          {/* For a failed run this message IS the result — same reading size as
              a model answer, not the size of the metadata around it. It is the
              whole failure, upstream provider messages included, rebuilt from
              externalMeta for rows that predate storedRunError. */}
          <div className="text-base leading-relaxed text-red-200/90 whitespace-pre-wrap break-words">
            {storedRunError(run) ?? "No error details recorded."}
          </div>
          <div className="text-xs text-red-300/60 mt-2">
            Failed runs are not scored and do not appear in leaderboards or comparisons.
          </div>
        </div>
      )}

      {/* Metadata grid */}
      <Zoomable label="Run metadata" className="block mb-8">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <MetaCard label="Provider" value={run.provider} />
        <MetaCard
          label="Challenge Version"
          value={
            run.challengeVersion
              ? `v${run.challengeVersion.majorVersion}.${run.challengeVersion.minorVersion}`
              : "—"
          }
        />
        <MetaCard
          label={run.challenge.chainMode === "sampler" ? "Samples" : "Turns"}
          value={String(run.turns.length)}
        />
        {/* "Batched" rather than a dash when there is no duration and the run
            came back from the Batch API: otherwise the blank reads as a
            recording failure, when in fact nothing measured it and nothing
            could. OpenRouter reports no latency for a batched generation —
            see lib/openrouterBatch.ts for the three sources that were checked. */}
        <MetaCard
          label="Duration"
          value={
            run.durationMs
              ? `${(run.durationMs / 1000).toFixed(1)}s`
              : run.batchId
                ? "Batched — not timed"
                : "—"
          }
        />
        <MetaCard
          label="Total Tokens"
          value={(run.totalInputTokens + run.totalOutputTokens).toLocaleString()}
        />
        <MetaCard label="Input Tokens" value={run.totalInputTokens.toLocaleString()} />
        <MetaCard label="Output Tokens" value={run.totalOutputTokens.toLocaleString()} />
        {totalReasoningTokens > 0 && (
          <MetaCard label="Reasoning Tokens" value={totalReasoningTokens.toLocaleString()} />
        )}
        {/* Always shown, including the null case, because the record of a run has
            to state the terms it was produced under and "default" is a term —
            not a blank. It is also unrecoverable after the fact: the completion
            never echoed an effort back, so if this row didn't record what was
            requested, nothing else knows. The hover carries whose default it is,
            which is the half the word drops. Reasoning *tokens* above are a
            different fact: they say how hard it thought, never who decided. */}
        <MetaCard
          label="Reasoning Effort"
          value={formatReasoningEffort(run.reasoningEffort)}
          hint={
            isReasoningEffort(run.reasoningEffort)
              ? `Sent reasoning.effort = "${run.reasoningEffort}". Effort rungs are not comparable across vendors.`
              : REASONING_EFFORT_DEFAULT_HINT
          }
        />
        {totalCachedTokens > 0 && (
          <MetaCard label="Cached Input Tokens" value={totalCachedTokens.toLocaleString()} />
        )}
        <MetaCard label="Est. Cost" value={`$${run.totalCostUsd.toFixed(4)}`} />
        <MetaCard
          label="Started"
          value={
            run.startedAt
              ? `${new Date(run.startedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC`
              : "\u2014"
          }
        />
        {run.providerName && <MetaCard label="OR Provider" value={run.providerName} />}
        {run.resolvedModel && run.resolvedModel !== run.model && (
          <MetaCard label="Resolved Model" value={run.resolvedModel} />
        )}
        {run.finishReason && <MetaCard label="Finish Reason" value={run.finishReason} />}
        {run.openrouterId && <MetaCard label="Generation ID" value={run.openrouterId} />}
      </div>
      {/* An agent run (docs/design/20261005_AGENTIC_CODING_RUNS.md): the session happened in
          OpenCode, so its shape is in externalMeta rather than in the turns. */}
      {agent && (
        <div className="mt-4 grid grid-cols-2 md:grid-cols-4 gap-4">
          <MetaCard
            label="Operator messages"
            value={String(agent.operatorTurns)}
            hint="The first is the task; every later one is steering."
          />
          <MetaCard
            label="Tool calls"
            value={`${agent.toolCalls}${agent.toolErrors ? ` (${agent.toolErrors} failed)` : ""}`}
          />
          <MetaCard
            label="Files changed"
            value={`${agent.diff.files} · +${agent.diff.insertions} −${agent.diff.deletions}`}
          />
          {agent.checks.length > 0 && (
            <MetaCard
              label="Checks passed"
              value={`${agent.checks.filter((c) => c.exitCode === 0).length} / ${agent.checks.length}`}
              hint={agent.checks.map((c) => `${c.name}: ${c.exitCode === 0 ? "pass" : c.timedOut ? "timeout" : `exit ${c.exitCode}`}`).join(" · ")}
            />
          )}
          {agent.judge && (
            <MetaCard
              label="Judge verdict"
              value={`${agent.judge.verdict} · ${agent.judge.score ?? "—"}/100`}
              hint={`${agent.judge.model} — a prediction to compare with the human score, never written to it`}
            />
          )}
          {agent.modelMismatch && (
            <MetaCard label="Model check" value="Other model answered" hint={agent.modelsSeen.join(", ")} />
          )}
        </div>
      )}
      </Zoomable>

      {/* Generated media, all of it, sized to fit on one screen */}
      {showGallery && (
        <section className="mb-8">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="text-lg font-semibold">
              Generated images ({galleryImages.length})
            </h2>
            <span className="text-xs text-zinc-500">
              Click a tile to enlarge \u00b7 \u2190/\u2192 to step through \u00b7 Esc to close
            </span>
          </div>
          <SampleGallery
            images={galleryImages}
            // Flagging writes PATCH /api/turns, which the public deploy strips.
            showFlags={run.challenge.chainMode === "sampler" && isAdminMode()}
          />
        </section>
      )}

      {/* Score form \u2014 admin-only; only for non-failed runs. Failed runs are
          intentionally unscored and excluded from leaderboards/aggregations. */}
      {!isFailed && (
        <AdminOnly>
          <section className="mb-8">
            <h2 className="text-lg font-semibold mb-3">Score</h2>
            <ScoreForm
              runId={run.id}
              scoringMethod={run.challenge.scoringMethod as "numeric" | "subjective"}
              currentScore={run.finalScore}
              currentLabel={run.scoreLabel}
              currentNotes={run.scoreNotes}
            />
          </section>
        </AdminOnly>
      )}

      {/* Chain controls \u2014 admin-only; only for OpenRouter-runnable runs. Manual
          runs grow via the add-result TurnEditor instead. These spend OpenRouter
          credits, so they must never render on the public site. */}
      {!isFailed &&
        run.provider === "openrouter" &&
        run.challenge.chainMode !== "single" &&
        run.challenge.chainMode !== "composite" && (
          <AdminOnly>
            <section className="mb-8">
              <ContinueChainButtons
                runId={run.id}
                chainMode={run.challenge.chainMode as "chat" | "sampler"}
                turnsUsed={run.turns.length}
                maxTurns={run.challenge.maxTurns}
              />
            </section>
          </AdminOnly>
        )}

      {/* Run-level artifacts only: input frames and manual-run uploads. Media a
          model generated belongs to a turn and renders with that turn below. */}
      {runLevelArtifacts.length > 0 && (
        <section className="mb-8">
          <h2 className="text-lg font-semibold mb-1">Run attachments</h2>
          <p className="text-xs text-zinc-500 mb-3">
            Inputs and files attached to the run itself. Model output is shown with its{" "}
            {run.challenge.chainMode === "sampler" ? "sample" : "turn"}.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {runLevelArtifacts.map((artifact) => (
              <ArtifactViewer key={artifact.id} artifact={artifact} textSize="base" />
            ))}
          </div>
        </section>
      )}

      {/* Turns / samples */}
      <section>
        <h2 className="text-lg font-semibold mb-4">
          {run.challenge.chainMode === "sampler" ? "Samples" : "Turns"} ({run.turns.length})
        </h2>
        <TurnsSection
          turns={turnsWithUsage}
          chainMode={run.challenge.chainMode as "single" | "chat" | "sampler"}
          compactMedia={showGallery}
        />
      </section>
    </div>
  );
}

type AgentRunMeta = {
  operatorTurns: number;
  toolCalls: number;
  toolErrors: number;
  diff: { files: number; insertions: number; deletions: number };
  checks: Array<{ name: string; exitCode: number | null; timedOut: boolean }>;
  judge: { model: string; verdict: string; score: number | null } | null;
  modelMismatch: boolean;
  modelsSeen: string[];
};

/** externalMeta written by scripts/agent-run.ts ingest, or null for any other run. */
function agentRunMeta(raw: string | null): AgentRunMeta | null {
  if (!raw) return null;
  try {
    const m = JSON.parse(raw) as Partial<AgentRunMeta> & { kind?: string };
    if (m.kind !== "agent-run" || !m.diff) return null;
    return {
      operatorTurns: m.operatorTurns ?? 0,
      toolCalls: m.toolCalls ?? 0,
      toolErrors: m.toolErrors ?? 0,
      diff: m.diff,
      checks: m.checks ?? [],
      judge: m.judge ?? null,
      modelMismatch: !!m.modelMismatch,
      modelsSeen: m.modelsSeen ?? [],
    };
  } catch {
    return null;
  }
}

function MetaCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3" title={hint}>
      <span className="text-xs text-zinc-500">{label}</span>
      <div className="text-sm font-medium mt-0.5">{value}</div>
    </div>
  );
}
