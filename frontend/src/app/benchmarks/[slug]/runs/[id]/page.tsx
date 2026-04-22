import { notFound } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { ScoreBadge } from "@/components/ScoreBadge";
import { ModelBadge } from "@/components/ModelBadge";
import { StatusBadge } from "@/components/StatusBadge";
import { ArtifactViewer } from "@/components/ArtifactViewer";
import { ScoreForm } from "./ScoreForm";
import { TurnsSection } from "./TurnsSection";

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
      turns: {
        include: { artifacts: true },
        orderBy: { turnNumber: "asc" },
      },
      artifacts: true,
      tags: { include: { tag: true } },
    },
  });

  if (!run) notFound();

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
          </div>
          <ScoreBadge score={run.finalScore} label={run.scoreLabel} size="lg" />
        </div>
      </div>

      {/* Metadata grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <MetaCard label="Provider" value={run.provider} />
        <MetaCard label="Challenge Version" value={`v${run.challengeVersion}`} />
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
      </div>

      {/* Score form */}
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

      {/* Turns */}
      <section>
        <h2 className="text-lg font-semibold mb-4">
          Turns ({run.turns.length})
        </h2>
        <TurnsSection turns={run.turns} />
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
