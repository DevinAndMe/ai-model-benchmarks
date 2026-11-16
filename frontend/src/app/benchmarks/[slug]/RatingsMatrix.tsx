"use client";

import { useState } from "react";
import Link from "next/link";
import { ModelBadge } from "@/components/ModelBadge";
import { ScoreBadge } from "@/components/ScoreBadge";

/** One cell of the ratings matrix: the best run a model had on a challenge. */
export type Cell = {
  runId: string;
  score: number;
  label: string | null;
  /** How many scored runs that model has on that challenge, best included. */
  runCount: number;
};

export type MatrixChallenge = { id: string; slug: string; title: string };

export type MatrixRow = {
  model: string;
  /** Keyed by challenge id. Missing key = that model never scored there. */
  cells: Record<string, Cell | undefined>;
};

/** How many challenge columns the grid shows before you ask for the rest. */
const DEFAULT_COLUMN_LIMIT = 7;

function cellTitle(model: string, challenge: string, cell: Cell) {
  const label = cell.label ? ` ${cell.label}` : "";
  const of = cell.runCount > 1 ? `, best of ${cell.runCount} runs` : "";
  return `${model} — ${challenge}: ${Math.round(cell.score)}${label}${of}. Open this run.`;
}

// The benchmark ratings grid.
//
// Two deliberate reductions, because this table is the one screen whose width
// grows with the size of the suite and a benchmark of thirty challenges is
// unreadable as thirty columns:
//
//   - challenges with no scored run never reach this component (an empty column
//     is pure width for no information), and neither do hidden ones;
//   - of what's left, only the newest DEFAULT_COLUMN_LIMIT are shown until you
//     ask for all of them.
//
// The average is computed over the *visible* columns, so a row always adds up
// to what is on screen. That means expanding can reorder the table — which is
// correct: it's a different comparison over a different set of challenges, and
// an average silently covering columns you can't see would be worse.
export function RatingsMatrix({
  benchmarkSlug,
  challenges,
  rows,
  totalChallenges,
}: {
  benchmarkSlug: string;
  /** Newest challenge first. Already filtered to scored + not hidden. */
  challenges: MatrixChallenge[];
  rows: MatrixRow[];
  /** Every listed challenge in the benchmark, scored or not. */
  totalChallenges: number;
}) {
  const [showAll, setShowAll] = useState(false);

  const hasMore = challenges.length > DEFAULT_COLUMN_LIMIT;
  const visible =
    showAll || !hasMore ? challenges : challenges.slice(0, DEFAULT_COLUMN_LIMIT);

  // Recomputed per visible set, then re-ranked. A model with nothing in any
  // visible column drops out entirely rather than sitting there as a row of
  // dashes with a meaningless average of 0.
  const visibleRows = rows
    .map((row) => {
      const scores = visible.map((c) => row.cells[c.id] ?? null);
      const scored = scores.filter((s): s is Cell => s !== null);
      const avg = scored.length
        ? scored.reduce((sum, s) => sum + s.score, 0) / scored.length
        : 0;
      return { model: row.model, scores, avg, scoredCount: scored.length };
    })
    .filter((row) => row.scoredCount > 0)
    .sort((a, b) => b.avg - a.avg || b.scoredCount - a.scoredCount);

  // A rank needs scores on at least half the columns shown. Without the rule a
  // model scored on one easy challenge outranks one scored on all seven.
  const minScored = Math.ceil(visible.length / 2);
  const ranked = visibleRows.filter((r) => r.scoredCount >= minScored);
  const unranked = visibleRows.filter((r) => r.scoredCount < minScored);

  return (
    <section>
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
        <div>
          <div className="flex items-baseline gap-3">
            <h2 className="text-lg font-semibold">Scores</h2>
            {hasMore && !showAll && (
              <span className="text-sm text-zinc-500">
                newest {visible.length} of {challenges.length}
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-500">
            {challenges.length} of {totalChallenges} challenge{totalChallenges === 1 ? "" : "s"}{" "}
            {challenges.length === 1 ? "has" : "have"} scored answers. Unscored answers are in the rounds above.
          </p>
          <p className="text-xs text-zinc-500">
            {`Average: the mean of a model's best score on each column shown, with the number of columns it covers. Ranked: scored on at least ${minScored} of the ${visible.length} columns shown.`}
          </p>
        </div>
        {hasMore && (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-xs font-medium text-zinc-300 hover:bg-zinc-700 hover:text-zinc-100 transition-colors"
          >
            {showAll ? `Show latest ${DEFAULT_COLUMN_LIMIT}` : `Show all ${challenges.length}`}
          </button>
        )}
      </div>

      {visibleRows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-zinc-700 p-12 text-center">
          <p className="text-zinc-500 mb-3">
            No scored results yet. A challenge appears here once one of its runs
            has a score.
          </p>
          <Link
            href={`/benchmarks/${benchmarkSlug}/challenges`}
            className="inline-flex items-center rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-500 transition-colors"
          >
            View Challenges
          </Link>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-800 text-left text-zinc-400">
                <th className="pb-3 pr-4 font-medium sticky left-0 bg-zinc-950 z-10">
                  Model
                </th>
                {visible.map((c) => (
                  <th key={c.id} className="pb-3 px-3 font-medium text-center min-w-[100px]">
                    <Link
                      href={`/benchmarks/${benchmarkSlug}/challenges/${c.slug}`}
                      className="hover:text-zinc-200 transition-colors"
                    >
                      {c.title}
                    </Link>
                  </th>
                ))}
                <th
                  className="pb-3 pl-3 font-medium text-center border-l border-zinc-700 min-w-[80px]"
                  title="Mean of this model's best score on each challenge shown above."
                >
                  Average
                </th>
              </tr>
            </thead>
            <tbody>
              {[...ranked, ...unranked].map((row, i) => (
                <tr
                  key={row.model}
                  className={`border-b border-zinc-800/50 hover:bg-zinc-900/50 transition-colors ${
                    i === ranked.length && ranked.length > 0 ? "border-t-2 border-t-zinc-700" : ""
                  }`}
                >
                  <td className="py-3 pr-4 sticky left-0 bg-zinc-950 z-10">
                    <div className="flex items-center gap-2">
                      <span
                        className="text-zinc-600 font-bold w-5 text-right text-xs"
                        title={i < ranked.length ? undefined : `Not ranked: fewer than ${minScored} scores in the columns shown`}
                      >
                        {i < ranked.length ? i + 1 : "–"}
                      </span>
                      <ModelBadge model={row.model} />
                    </div>
                  </td>
                  {row.scores.map((s, j) => (
                    <td key={visible[j].id} className="p-0 text-center">
                      {s ? (
                        // The whole cell is the hit area, not just the badge:
                        // a score is only interesting next to the run that
                        // produced it, so make that one click away.
                        <Link
                          href={`/benchmarks/${benchmarkSlug}/runs/${s.runId}`}
                          title={cellTitle(row.model, visible[j].title, s)}
                          className="flex items-center justify-center py-3 px-3 rounded transition-colors hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                        >
                          <ScoreBadge score={s.score} label={s.label} size="sm" />
                        </Link>
                      ) : (
                        <span className="block py-3 px-3 text-zinc-700">--</span>
                      )}
                    </td>
                  ))}
                  <td className="py-3 pl-3 text-center border-l border-zinc-700 whitespace-nowrap">
                    <ScoreBadge score={Math.round(row.avg * 10) / 10} size="sm" />
                    <span className="ml-1.5 text-xs text-zinc-500">over {row.scoredCount}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
