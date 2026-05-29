import { notFound } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { ScoreBadge } from "@/components/ScoreBadge";
import { ModelBadge } from "@/components/ModelBadge";
import { StatusBadge } from "@/components/StatusBadge";
import { ArtifactViewer } from "@/components/ArtifactViewer";
import { ScoreForm } from "./ScoreForm";
import { TurnsSection } from "./TurnsSection";
import { ContinueChainButtons } from "./ContinueChainButtons";
import { ChainBadge } from "@/components/ChainBadge";
import { AdminOnly } from "@/components/AdminOnly";

export const dynamic = "force-dynamic";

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
      turns: {
        include: { artifacts: true },
        orderBy: { turnNumber: "asc" },
      },
      artifacts: true,
      tags: { include: { tag: true } },
    },
  });

  if (!run) notFound();

  const isFailed = run.status === "failed";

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
          <span className="text-zinc-500">Run</span>
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold">Run Detail</h1>
            <StatusBadge status={run.status as "completed"} />
            <ModelBadge model={run.model} />
            <ChainBadge chainMode={run.challenge.chainMode} count={run.turns.length} />
          </div>
          {!isFailed && (
            <ScoreBadge score={run.finalScore} label={run.scoreLabel} size="lg" />
          )}
        </div>
      </div>

      {isFailed && (
        <div className="mb-6 rounded-lg border border-red-500/30 bg-red-500/5 p-4">
          <div className="text-sm font-semibold text-red-300 mb-1">Run failed</div>
          <div className="text-sm text-red-200/90 whitespace-pre-wrap break-words">
            {run.errorMessage ?? "No error details recorded."}
          </div>
          <div className="text-xs text-red-300/60 mt-2">
            Failed runs are not scored and do not appear in leaderboards or comparisons.
          </div>
        </div>
      )}

      {/* Metadata grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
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
        <MetaCard
          label="Duration"
          value={run.durationMs ? `${(run.durationMs / 1000).toFixed(1)}s` : "\u2014"}
        />
        <MetaCard
          label="Total Tokens"
          value={(run.totalInputTokens + run.totalOutputTokens).toLocaleString()}
        />
        <MetaCard label="Input Tokens" value={run.totalInputTokens.toLocaleString()} />
        <MetaCard label="Output Tokens" value={run.totalOutputTokens.toLocaleString()} />
        <MetaCard label="Est. Cost" value={`$${run.totalCostUsd.toFixed(4)}`} />
        <MetaCard
          label="Started"
          value={run.startedAt ? new Date(run.startedAt).toLocaleString() : "\u2014"}
        />
        {run.providerName && <MetaCard label="OR Provider" value={run.providerName} />}
        {run.resolvedModel && run.resolvedModel !== run.model && (
          <MetaCard label="Resolved Model" value={run.resolvedModel} />
        )}
        {run.finishReason && <MetaCard label="Finish Reason" value={run.finishReason} />}
        {run.openrouterId && <MetaCard label="Generation ID" value={run.openrouterId} />}
      </div>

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
        run.challenge.chainMode !== "single" && (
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

      {/* Run-level artifacts */}
      {run.artifacts.length > 0 && (
        <section className="mb-8">
          <h2 className="text-lg font-semibold mb-3">Artifacts</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {run.artifacts.map((artifact) => (
              <ArtifactViewer key={artifact.id} artifact={artifact} />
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
          turns={run.turns}
          chainMode={run.challenge.chainMode as "single" | "chat" | "sampler"}
        />
      </section>
    </div>
  );
}

function MetaCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3">
      <span className="text-xs text-zinc-500">{label}</span>
      <div className="text-sm font-medium mt-0.5">{value}</div>
    </div>
  );
}
