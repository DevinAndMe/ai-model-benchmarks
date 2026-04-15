import Link from "next/link";
import { prisma } from "@/lib/db";
import { ScoreBadge } from "@/components/ScoreBadge";
import { ModelBadge } from "@/components/ModelBadge";
import { StatusBadge } from "@/components/StatusBadge";
import { FlaskConical, Play, GitCompareArrows, TrendingUp } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const [challengeCount, runCount, completedRuns, recentRuns, distinctModels] =
    await Promise.all([
      prisma.challenge.count(),
      prisma.run.count(),
      prisma.run.count({ where: { status: "completed" } }),
      prisma.run.findMany({
        take: 10,
        orderBy: { createdAt: "desc" },
        include: {
          challenge: { select: { title: true, slug: true, type: true } },
          artifacts: { take: 1 },
        },
      }),
      prisma.run.findMany({ select: { model: true }, distinct: ["model"] }),
    ]);

  const topScores = await prisma.run.findMany({
    where: { status: "completed", finalScore: { not: null } },
    orderBy: { finalScore: "desc" },
    take: 10,
    distinct: ["challengeId"],
    include: {
      challenge: { select: { title: true, slug: true } },
    },
  });

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
      <h1 className="text-3xl font-bold mb-8">Dashboard</h1>

      {/* Stats cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <StatCard
          icon={<FlaskConical className="h-5 w-5 text-purple-400" />}
          label="Challenges"
          value={challengeCount}
          href="/challenges"
        />
        <StatCard
          icon={<Play className="h-5 w-5 text-blue-400" />}
          label="Total Runs"
          value={runCount}
          href="/runs"
        />
        <StatCard
          icon={<TrendingUp className="h-5 w-5 text-emerald-400" />}
          label="Completed"
          value={completedRuns}
        />
        <StatCard
          icon={<GitCompareArrows className="h-5 w-5 text-amber-400" />}
          label="Models Tested"
          value={distinctModels.length}
          href="/compare"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Recent runs */}
        <section>
          <h2 className="text-xl font-semibold mb-4">Recent Runs</h2>
          {recentRuns.length === 0 ? (
            <EmptyState
              message="No runs yet"
              action={{ label: "Create a Challenge", href: "/challenges" }}
            />
          ) : (
            <div className="space-y-2">
              {recentRuns.map((run) => (
                <Link
                  key={run.id}
                  href={`/runs/${run.id}`}
                  className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-900/50 p-3 hover:bg-zinc-900 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <StatusBadge status={run.status as "completed"} />
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">
                        {run.challenge.title}
                      </div>
                      <ModelBadge model={run.model} />
                    </div>
                  </div>
                  <ScoreBadge score={run.finalScore} label={run.scoreLabel} size="sm" />
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Leaderboard */}
        <section>
          <h2 className="text-xl font-semibold mb-4">Top Scores</h2>
          {topScores.length === 0 ? (
            <EmptyState message="No scored runs yet" />
          ) : (
            <div className="space-y-2">
              {topScores.map((run, i) => (
                <Link
                  key={run.id}
                  href={`/runs/${run.id}`}
                  className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-900/50 p-3 hover:bg-zinc-900 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-lg font-bold text-zinc-500 w-6 text-right">
                      {i + 1}
                    </span>
                    <div>
                      <div className="text-sm font-medium">{run.challenge.title}</div>
                      <ModelBadge model={run.model} />
                    </div>
                  </div>
                  <ScoreBadge score={run.finalScore} label={run.scoreLabel} size="sm" />
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  href,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  href?: string;
}) {
  const content = (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 hover:bg-zinc-900 transition-colors">
      <div className="flex items-center gap-2 mb-1">
        {icon}
        <span className="text-sm text-zinc-400">{label}</span>
      </div>
      <div className="text-2xl font-bold">{value}</div>
    </div>
  );

  return href ? <Link href={href}>{content}</Link> : content;
}

function EmptyState({
  message,
  action,
}: {
  message: string;
  action?: { label: string; href: string };
}) {
  return (
    <div className="rounded-lg border border-dashed border-zinc-700 p-8 text-center">
      <p className="text-zinc-500 mb-3">{message}</p>
      {action && (
        <Link
          href={action.href}
          className="inline-flex items-center rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-500 transition-colors"
        >
          {action.label}
        </Link>
      )}
    </div>
  );
}
