import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { ModelBadge } from "@/components/ModelBadge";
import { compositeSlot, compositeTakes, parseCompositePrompt } from "@/lib/composite";

export const dynamic = "force-dynamic";

// One page for a benchmark's composite challenges: every model against every
// question, so a topic reads at a glance instead of through dozens of run pages.
// Each cell counts passing takes, and links to the run that holds the answers.

type Row = {
  model: string;
  runId: string;
  score: number;
  passes: (number | null)[];
  takes: number;
  cutOff: number;
  answered: number;
  outputTokens: number;
  costUsd: number;
  /** Unpinned routing can send one run's answers to several hosts. */
  hosts: string[];
};

/** A short column name: the function or element id the question asks for. */
function questionName(question: string): string {
  const id = /id="([^"]+)"/.exec(question)?.[1];
  if (id) return id;
  const code = /`([A-Za-z_][\w]*)/.exec(question.slice(question.search(/Write `/) >= 0 ? question.search(/Write `/) : 0))?.[1];
  return code ?? "?";
}

function cellClass(passes: number | null, takes: number): string {
  if (passes === null) return "bg-zinc-900 text-zinc-600";
  if (passes === takes) return "bg-emerald-700 text-emerald-50";
  if (passes === 0) return "bg-red-950 text-red-300";
  return "bg-amber-700 text-amber-50";
}

export default async function ScoreboardPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const benchmark = await prisma.benchmark.findUnique({
    where: { slug },
    select: {
      title: true,
      color: true,
      challenges: {
        where: { chainMode: "composite" },
        orderBy: { title: "asc" },
        select: {
          id: true,
          slug: true,
          title: true,
          maxTurns: true,
          openingPrompt: true,
          runs: {
            where: { status: "completed", finalScore: { not: null } },
            orderBy: { startedAt: "desc" },
            select: {
              id: true,
              model: true,
              finalScore: true,
              totalOutputTokens: true,
              totalCostUsd: true,
              providerName: true,
              challengeVersion: { select: { openingPrompt: true } },
              turns: { select: { turnNumber: true, rawScore: true, finishReason: true, providerName: true } },
            },
          },
        },
      },
    },
  });
  if (!benchmark) notFound();

  const topics = benchmark.challenges.map((challenge) => {
    const parts = parseCompositePrompt(challenge.openingPrompt ?? "").parts;
    const takes = compositeTakes(challenge.maxTurns, parts.length);
    const instructions = parseCompositePrompt(challenge.openingPrompt ?? "").instructions;
    const questions = parts.map((p) => p.slice(instructions.length).trim());

    // A model's latest scored run stands for it, so a re-run replaces the old row.
    const seen = new Set<string>();
    const rows: Row[] = [];
    for (const run of challenge.runs) {
      if (seen.has(run.model)) continue;
      seen.add(run.model);
      const passes: (number | null)[] = parts.map(() => null);
      let cutOff = 0;
      let answered = 0;
      for (const turn of run.turns) {
        const { part } = compositeSlot(turn.turnNumber, takes);
        if (part >= parts.length || turn.rawScore === null) continue;
        passes[part] = (passes[part] ?? 0) + (turn.rawScore > 0 ? 1 : 0);
        answered++;
        if (turn.finishReason === "length") cutOff++;
      }
      rows.push({
        model: run.model,
        runId: run.id,
        score: run.finalScore ?? 0,
        passes,
        takes,
        cutOff,
        answered,
        outputTokens: answered ? Math.round(run.totalOutputTokens / answered) : 0,
        costUsd: run.totalCostUsd,
        hosts: [...new Set(run.turns.map((t) => t.providerName).filter((p): p is string => !!p))].sort(),
      });
    }
    rows.sort((a, b) => b.score - a.score || a.model.localeCompare(b.model));
    return { ...challenge, questions, takes, rows };
  });

  // Only models with a score on every topic get an overall number, so a model is
  // never ranked on its easiest topic alone.
  const overall = new Map<string, number[]>();
  for (const topic of topics) {
    for (const row of topic.rows) {
      overall.set(row.model, [...(overall.get(row.model) ?? []), row.score]);
    }
  }
  const standings = [...overall.entries()]
    .filter(([, scores]) => scores.length === topics.length && topics.length > 1)
    .map(([model, scores]) => ({
      model,
      scores,
      mean: scores.reduce((a, b) => a + b, 0) / scores.length,
    }))
    .sort((a, b) => b.mean - a.mean);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <h1 className="text-3xl font-bold" style={{ color: benchmark.color ?? "rgb(228 228 231)" }}>
        {benchmark.title} scoreboard
      </h1>
      <p className="mt-1 max-w-2xl text-zinc-400">
        Each question is sent on its own with a fresh context and graded by running or rendering the
        answer. A cell shows how many takes passed.
      </p>

      {topics.every((t) => t.rows.length === 0) && (
        <p className="mt-8 text-zinc-500">No graded composite runs yet.</p>
      )}

      {standings.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-lg font-semibold text-zinc-200">Overall</h2>
          <div className="overflow-x-auto rounded-lg border border-zinc-800">
            <table className="w-full min-w-[480px] text-sm">
              <thead className="bg-zinc-900 text-left text-xs text-zinc-400">
                <tr>
                  <th className="px-3 py-2 font-medium">Model</th>
                  <th className="px-3 py-2 text-right font-medium">Mean</th>
                  {topics.map((t) => (
                    <th key={t.id} className="px-3 py-2 text-right font-medium">
                      {t.title}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800">
                {standings.map((s) => (
                  <tr key={s.model}>
                    <td className="px-3 py-2">
                      <ModelBadge model={s.model} />
                    </td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums text-zinc-100">
                      {s.mean.toFixed(1)}%
                    </td>
                    {s.scores.map((score, i) => (
                      <td key={i} className="px-3 py-2 text-right tabular-nums text-zinc-400">
                        {score.toFixed(1)}%
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {topics
        .filter((t) => t.rows.length > 0)
        .map((topic) => (
          <section key={topic.id} className="mt-10">
            <h2 className="mb-3 text-lg font-semibold text-zinc-200">
              <Link href={`/benchmarks/${slug}/challenges/${topic.slug}`} className="hover:underline">
                {topic.title}
              </Link>
              <span className="ml-2 text-sm font-normal text-zinc-500">
                {topic.takes} takes per question
              </span>
            </h2>
            <div className="overflow-x-auto rounded-lg border border-zinc-800">
              <table className="w-full min-w-[1000px] text-sm">
                <thead className="bg-zinc-900 text-xs text-zinc-400">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">Model</th>
                    <th className="px-3 py-2 text-right font-medium">Score</th>
                    {topic.questions.map((q, i) => (
                      <th key={i} title={q} className="px-1 py-2 text-center font-mono text-[11px] font-normal">
                        {questionName(q)}
                      </th>
                    ))}
                    <th className="px-3 py-2 text-right font-medium" title="Answers that hit the token limit">
                      Cut off
                    </th>
                    <th className="px-3 py-2 text-right font-medium">Avg tokens</th>
                    <th className="px-3 py-2 text-right font-medium">Cost</th>
                    <th className="px-3 py-2 text-left font-medium">Hosts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800">
                  {topic.rows.map((row) => (
                    <tr key={row.model}>
                      <td className="px-3 py-1.5">
                        <Link href={`/benchmarks/${slug}/runs/${row.runId}`}>
                          <ModelBadge model={row.model} />
                        </Link>
                      </td>
                      <td className="px-3 py-1.5 text-right font-semibold tabular-nums text-zinc-100">
                        {row.score.toFixed(1)}%
                      </td>
                      {row.passes.map((passes, i) => (
                        <td key={i} className="px-0.5 py-1.5">
                          <div
                            title={`${topic.questions[i]}\n\n${passes ?? "No"} of ${row.takes} takes passed`}
                            className={`rounded py-1 text-center text-xs tabular-nums ${cellClass(passes, row.takes)}`}
                          >
                            {passes ?? "-"}
                          </div>
                        </td>
                      ))}
                      <td className="px-3 py-1.5 text-right tabular-nums text-zinc-400">{row.cutOff}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums text-zinc-400">
                        {row.outputTokens.toLocaleString("en-US")}
                      </td>
                      <td className="px-3 py-1.5 text-right tabular-nums text-zinc-400">
                        ${row.costUsd.toFixed(4)}
                      </td>
                      <td className="px-3 py-1.5 text-xs text-zinc-500" title={row.hosts.join(", ")}>
                        {row.hosts.length === 1 ? row.hosts[0] : `${row.hosts.length} hosts`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
    </div>
  );
}
