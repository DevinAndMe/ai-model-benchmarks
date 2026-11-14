"use client";

// The benchmark cards, plus the switch that decides whether each one claims a
// winner.
//
// ─── Why "Top:" is off by default ──────────────────────────────────────────
//
// The top row is `argmax(mean(finalScore))` over every scored run in the
// benchmark, and that is a fair summary only when the scoring is roughly
// complete. It usually isn't: scoring a round is a manual act done while
// recording, so most rounds have a handful of columns scored and the rest left
// null — and a model scored once, well, on one challenge outranks a model
// scored twenty times. `qwen/qwen3.8-27b` reading as the top coding model is
// exactly that artifact, not a result.
//
// The home page is also the first thing on screen in a recording, so a wrong
// superlative there is a wrong superlative on camera, stated by the app rather
// than by anyone who could qualify it. Hence: hidden unless asked for, and
// asked for fresh each time. This state is deliberately NOT persisted —
// localStorage would mean a box ticked during one session is still ticked at
// the top of the next recording, which is the failure this exists to prevent.
// One click brings it back when the numbers are worth looking at.
//
// The switch exists in admin mode only. Most rounds are unscored, so on the
// public site the cards state counts and nothing else.

import { useState } from "react";
import Link from "next/link";
import { FlaskConical, Trophy } from "lucide-react";

import { ModelBadge } from "@/components/ModelBadge";

export type BenchmarkCard = {
  id: string;
  slug: string;
  title: string;
  description: string;
  color: string | null;
  challengeCount: number;
  totalRuns: number;
  modelsCount: number;
  topModel: { model: string; avgScore: number; runCount: number } | null;
};

export function HomeBenchmarkGrid({
  cards,
  canShowTop,
}: {
  cards: BenchmarkCard[];
  canShowTop: boolean;
}) {
  const [showTop, setShowTop] = useState(false);

  return (
    <>
      <div className="mb-8 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Benchmarks</h1>
          <p className="text-zinc-400 mt-1">
            Every model&apos;s answer to the same prompts, grouped by theme
          </p>
        </div>

        {canShowTop && (
        <label
          className="flex items-center gap-2 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer select-none mt-1.5 flex-shrink-0"
          title="Averages every scored run in the benchmark and names the highest. Scoring is usually partial, so a model scored once can outrank one scored twenty times — off by default so the home page never states a ranking the numbers don't support."
        >
          <input
            type="checkbox"
            checked={showTop}
            onChange={(e) => setShowTop(e.target.checked)}
            className="h-3.5 w-3.5 accent-amber-500"
          />
          Show top model
        </label>
        )}
      </div>

      {cards.length === 0 ? (
        <div className="rounded-lg border border-dashed border-zinc-700 p-12 text-center">
          <p className="text-zinc-500 mb-3">No benchmarks yet.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {cards.map((b) => (
            <Link
              key={b.id}
              href={`/benchmarks/${b.slug}`}
              className="group rounded-lg border border-zinc-800 bg-zinc-900/50 p-5 hover:bg-zinc-900 hover:border-zinc-700 transition-all"
            >
              <div className="flex items-start justify-between mb-3">
                <div>
                  <h2
                    className="text-xl font-bold group-hover:brightness-125 transition-all"
                    style={{ color: b.color ?? "rgb(228 228 231)" }}
                  >
                    {b.title}
                  </h2>
                  <p className="text-sm text-zinc-400 mt-1 line-clamp-2">
                    {b.description}
                  </p>
                </div>
                {b.color && (
                  <div
                    className="h-3 w-3 rounded-full flex-shrink-0 mt-1.5"
                    style={{ backgroundColor: b.color }}
                  />
                )}
              </div>

              {/* Stats row */}
              <div className="flex items-center gap-4 text-xs text-zinc-500">
                <span className="flex items-center gap-1">
                  <FlaskConical className="h-3.5 w-3.5" />
                  {b.challengeCount} challenge{b.challengeCount !== 1 ? "s" : ""}
                </span>
                <span>
                  {b.totalRuns} answer{b.totalRuns !== 1 ? "s" : ""}
                </span>
                {b.modelsCount > 0 && (
                  <span>
                    {b.modelsCount} model{b.modelsCount !== 1 ? "s" : ""}
                  </span>
                )}
              </div>

              {/* Top model — hidden unless the box above is ticked. */}
              {showTop &&
                (b.topModel ? (
                  <div className="mt-3 flex items-center gap-2 rounded-md bg-zinc-800/50 border border-zinc-800 px-3 py-2">
                    <Trophy className="h-4 w-4 text-amber-400" />
                    <span className="text-xs text-zinc-400">Top:</span>
                    <ModelBadge model={b.topModel.model} />
                    <span className="text-xs font-medium text-zinc-300 ml-auto">
                      {b.topModel.avgScore} avg
                      <span className="text-zinc-500 font-normal">
                        {" "}
                        · {b.topModel.runCount} scored
                      </span>
                    </span>
                  </div>
                ) : (
                  <div className="mt-3 text-xs text-zinc-600 italic">
                    No scored runs yet
                  </div>
                ))}
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
