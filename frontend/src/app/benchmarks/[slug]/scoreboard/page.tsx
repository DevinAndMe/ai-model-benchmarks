import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { pageMetadata } from "@/lib/seo";
import { ModelBadge } from "@/components/ModelBadge";
import {
  compositeSlot,
  compositeTakes,
  entrantKey,
  parseCompositeMeta,
  parseCompositePrompt,
} from "@/lib/composite";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const b = await prisma.benchmark.findUnique({ where: { slug }, select: { title: true } });
  if (!b) return { title: "Benchmark not found" };
  return pageMetadata({
    title: `${b.title} scoreboard: models ranked by score`,
    description: `AI models ranked by their scores on the ${b.title} challenges, with the answer behind each score.`,
    path: `/benchmarks/${slug}/scoreboard`,
  });
}

// One page for a benchmark's composite challenges: every entrant against every
// question, so a topic reads at a glance instead of through dozens of run pages.
//
// An entrant is a model on one host at one thinking setting. Those change results,
// so each combination gets its own row with its setup in plain view. Runs sent with
// open routing mix hosts within a run, so they stay out unless asked for.

type Row = {
  key: string;
  model: string;
  runId: string;
  score: number;
  host: string;
  quantization: string;
  thinking: string;
  passes: (number | null)[];
  takes: number;
  cutOff: number;
  noResponse: number;
  avgTokens: number;
  avgReasoning: number;
  costUsd: number;
  temperature: number;
};

/** A short column name: the function or element id the question asks for. */
function questionName(question: string): string {
  const id = /id="([^"]+)"/.exec(question)?.[1];
  if (id) return id;
  return /`([A-Za-z_][\w-]*)/.exec(question)?.[1] ?? "?";
}

function cellClass(passes: number | null, takes: number): string {
  if (passes === null) return "bg-zinc-900 text-zinc-600";
  if (passes === takes) return "bg-emerald-700 text-emerald-50";
  if (passes === 0) return "bg-red-950 text-red-300";
  return "bg-amber-700 text-amber-50";
}

function Setup({ row }: { row: Pick<Row, "host" | "quantization" | "thinking"> }) {
  return (
    <>
      <td className="whitespace-nowrap px-2 py-1.5 text-xs text-zinc-300">{row.host}</td>
      <td className="px-2 py-1.5 font-mono text-xs text-zinc-300">{row.quantization}</td>
      <td className="px-2 py-1.5 text-xs text-zinc-300">{row.thinking}</td>
    </>
  );
}

export default async function ScoreboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ mixed?: string }>;
}) {
  const { slug } = await params;
  const showMixed = (await searchParams).mixed === "1";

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
              externalMeta: true,
              turns: {
                select: { turnNumber: true, rawScore: true, finishReason: true, providerName: true },
              },
            },
          },
        },
      },
    },
  });
  // Only composite challenges have a scoreboard; elsewhere the page is a 404
  // rather than a title over "No graded runs yet".
  if (!benchmark || benchmark.challenges.every((c) => c.runs.length === 0)) notFound();

  let hiddenMixed = 0;
  const topics = benchmark.challenges.map((challenge) => {
    const { parts, instructions } = parseCompositePrompt(challenge.openingPrompt ?? "");
    const takes = compositeTakes(challenge.maxTurns, parts.length);
    const questions = parts.map((p) => p.slice(instructions.length).trim());

    // An entrant's latest scored run stands for it, so a re-run replaces the old row.
    const seen = new Set<string>();
    const rows: Row[] = [];
    for (const run of challenge.runs) {
      const meta = parseCompositeMeta(run.externalMeta);
      if (!meta?.host && !showMixed) {
        hiddenMixed++;
        continue;
      }
      const key = entrantKey(run.model, meta);
      if (seen.has(key)) continue;
      seen.add(key);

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
      const hosts = new Set(run.turns.map((t) => t.providerName).filter(Boolean));
      rows.push({
        key,
        model: run.model,
        runId: run.id,
        score: run.finalScore ?? 0,
        host: meta?.host?.tag ?? `${hosts.size} mixed`,
        quantization: meta?.host?.quantization ?? "?",
        thinking: meta?.thinking ?? "default",
        passes,
        takes,
        cutOff,
        noResponse: parts.length * takes - answered,
        avgTokens: answered ? Math.round(run.totalOutputTokens / answered) : 0,
        avgReasoning: answered && meta ? Math.round(meta.reasoningTokens / answered) : 0,
        costUsd: run.totalCostUsd,
        temperature: meta?.temperature ?? 0.7,
      });
    }
    rows.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
    return { ...challenge, questions, takes, rows };
  });

  // Only entrants with a score on every topic get an overall number, so nothing is
  // ranked on its easiest topic alone.
  const overall = new Map<string, { row: Row; scores: (number | null)[] }>();
  topics.forEach((topic, t) => {
    for (const row of topic.rows) {
      const entry = overall.get(row.key) ?? { row, scores: topics.map(() => null) };
      entry.scores[t] = row.score;
      overall.set(row.key, entry);
    }
  });
  const standings = [...overall.values()]
    .filter((e) => topics.length > 1 && e.scores.every((s) => s !== null))
    .map((e) => ({
      ...e,
      mean: (e.scores as number[]).reduce((a, b) => a + b, 0) / e.scores.length,
    }))
    .sort((a, b) => b.mean - a.mean || a.row.key.localeCompare(b.row.key));
  const unranked = overall.size - standings.length;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <h1 className="text-3xl font-bold" style={{ color: benchmark.color ?? "rgb(228 228 231)" }}>
        {benchmark.title} scoreboard
      </h1>
      <p className="mt-1 max-w-3xl text-zinc-400">
        Each row is one model on one host at one thinking setting. Each question is sent on its own with
        a fresh context and graded by running or rendering the answer. A cell shows how many takes passed.
        Thinking &ldquo;default&rdquo; means no setting was sent, so the host decides; the reasoning column
        shows what it did.
      </p>
      {(hiddenMixed > 0 || showMixed) && (
        <p className="mt-2 text-sm text-zinc-500">
          {showMixed ? (
            <Link href={`/benchmarks/${slug}/scoreboard`} className="underline hover:text-zinc-300">
              Hide runs with mixed hosts
            </Link>
          ) : (
            <Link href={`/benchmarks/${slug}/scoreboard?mixed=1`} className="underline hover:text-zinc-300">
              Show {hiddenMixed} earlier runs with mixed hosts
            </Link>
          )}
        </p>
      )}

      {topics.every((t) => t.rows.length === 0) && (
        <p className="mt-8 text-zinc-500">No graded runs yet.</p>
      )}

      {standings.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-lg font-semibold text-zinc-200">Overall</h2>
          <div className="overflow-x-auto rounded-lg border border-zinc-800">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-zinc-900 text-left text-xs text-zinc-400">
                <tr>
                  <th className="px-3 py-2 font-medium">Model</th>
                  <th className="px-2 py-2 font-medium">Host</th>
                  <th className="px-2 py-2 font-medium">Quant.</th>
                  <th className="px-2 py-2 font-medium">Thinking</th>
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
                  <tr key={s.row.key}>
                    <td className="px-3 py-1.5">
                      <ModelBadge model={s.row.model} />
                    </td>
                    <Setup row={s.row} />
                    <td className="px-3 py-1.5 text-right font-semibold tabular-nums text-zinc-100">
                      {s.mean.toFixed(1)}%
                    </td>
                    {s.scores.map((score, i) => (
                      <td key={i} className="px-3 py-1.5 text-right tabular-nums text-zinc-400">
                        {score?.toFixed(1)}%
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {unranked > 0 && (
            <p className="mt-2 text-sm text-zinc-500">
              {unranked} {unranked === 1 ? "entrant has" : "entrants have"} no score on at least one topic and {unranked === 1 ? "is" : "are"} left
              out of this table. The topic tables below still show them.
            </p>
          )}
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
              <table className="w-full min-w-[1180px] table-fixed text-sm">
                <colgroup>
                  <col className="w-44" />
                  <col className="w-32" />
                  <col className="w-14" />
                  <col className="w-16" />
                  <col className="w-16" />
                  {topic.questions.map((_, i) => (
                    <col key={i} />
                  ))}
                  <col className="w-14" />
                  <col className="w-20" />
                  <col className="w-20" />
                  <col className="w-20" />
                </colgroup>
                <thead className="bg-zinc-900 text-xs text-zinc-400">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">Model</th>
                    <th className="px-2 py-2 text-left font-medium">Host</th>
                    <th className="px-2 py-2 text-left font-medium">Quant.</th>
                    <th className="px-2 py-2 text-left font-medium">Thinking</th>
                    <th className="px-2 py-2 text-right font-medium">Score</th>
                    {topic.questions.map((q, i) => (
                      <th key={i} title={q} className="truncate px-0.5 py-2 text-center font-mono text-[10px] font-normal">
                        {questionName(q)}
                      </th>
                    ))}
                    <th className="px-2 py-2 text-right font-medium" title="Answers that hit the token limit">
                      Cut off
                    </th>
                    <th className="px-2 py-2 text-right font-medium" title="Average output tokens per answer">
                      Avg tok.
                    </th>
                    <th className="px-2 py-2 text-right font-medium" title="Average reasoning tokens the host reported per answer">
                      Reasoning
                    </th>
                    <th className="px-3 py-2 text-right font-medium">Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800">
                  {topic.rows.map((row) => (
                    <tr key={row.key}>
                      <td className="truncate px-3 py-1.5">
                        <Link href={`/benchmarks/${slug}/runs/${row.runId}`}>
                          <ModelBadge model={row.model} />
                        </Link>
                      </td>
                      <Setup row={row} />
                      <td
                        className="px-2 py-1.5 text-right font-semibold tabular-nums text-zinc-100"
                        title={row.noResponse ? `${row.noResponse} questions have no answer (provider failure or spend cap) and are not scored` : undefined}
                      >
                        {row.score.toFixed(1)}%{row.noResponse ? "*" : ""}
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
                      <td className="px-2 py-1.5 text-right tabular-nums text-zinc-400">{row.cutOff}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-zinc-400">
                        {row.avgTokens.toLocaleString("en-US")}
                      </td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-zinc-400">
                        {row.avgReasoning.toLocaleString("en-US")}
                      </td>
                      <td className="px-3 py-1.5 text-right tabular-nums text-zinc-400">
                        ${row.costUsd.toFixed(4)}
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
