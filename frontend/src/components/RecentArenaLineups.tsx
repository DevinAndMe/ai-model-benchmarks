"use client";

// "Recent Arena Lineups" — the rounds most recently added to, three at a time.
// On the home page across every benchmark; on a benchmark page narrowed to that
// one, where the heading already names it and each row drops the label; on a
// model page narrowed to the rounds that model was a column in.
//
// The ordering that makes this section useful is explained where it is computed
// (src/lib/recentArenaLineups.ts): a round grows over days as new models land,
// so these are sorted by when the NEWEST COLUMN JOINED, not by when the round
// was first fanned out. Each row goes straight back into the arena with that
// round restored — the trip the history screen used to be the only way to make.

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronUp, Clapperboard, Layers, Music } from "lucide-react";

import { ModelBadge } from "@/components/ModelBadge";
// Type-only, so the loader's Prisma import never follows it into the client
// bundle.
import type { ArenaLineupCard } from "@/lib/recentArenaLineups";

const COLLAPSED = 3;
/** How many models a row lists before the rest collapse into "+N more". */
const BADGE_LIMIT = 8;

/** The highlighted model first, so BADGE_LIMIT can never hide the one model the
    page is about; the rest keep their newest-added-first order. */
function orderModels(models: string[], highlight?: string) {
  if (!highlight || !models.includes(highlight)) return models;
  return [highlight, ...models.filter((m) => m !== highlight)];
}

export function RecentArenaLineups({
  lineups,
  /** Off on a benchmark page, where every row would name the same benchmark. */
  showBenchmark = true,
  /** Set on a model page: this model's badge leads every row and is ringed, so
      it stays visible in a lineup long enough to collapse into "+N more". */
  highlightModel,
}: {
  lineups: ArenaLineupCard[];
  showBenchmark?: boolean;
  highlightModel?: string;
}) {
  const [expanded, setExpanded] = useState(false);

  if (lineups.length === 0) return null;

  const shown = expanded ? lineups : lineups.slice(0, COLLAPSED);
  const hidden = lineups.length - COLLAPSED;

  return (
    <section className="mb-10">
      <div className="mb-3 flex items-baseline gap-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Layers className="h-4 w-4 text-purple-400" />
          Recent Arena Lineups
        </h2>
        <span className="text-xs text-zinc-500">
          {highlightModel ? "most recently run first" : "newest column first"}
        </span>
      </div>

      <ul className="space-y-2">
        {shown.map((l) => (
          <li key={l.sessionId}>
            <Link
              href={l.href}
              className="group flex gap-3 rounded-lg border border-zinc-800 bg-zinc-900/50 p-3 hover:border-zinc-700 hover:bg-zinc-900 transition-colors"
            >
              {l.frameUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={l.frameUrl}
                  alt=""
                  className="h-14 w-24 shrink-0 rounded-md border border-zinc-800 object-cover"
                />
              ) : l.clipKind ? (
                <div className="flex h-14 w-24 shrink-0 flex-col items-center justify-center gap-1 rounded-md border border-zinc-800 bg-black/40 text-[10px] text-zinc-400">
                  {l.clipKind === "audio" ? (
                    <Music className="h-4 w-4 text-blue-400" />
                  ) : (
                    <Clapperboard className="h-4 w-4 text-blue-400" />
                  )}
                  {l.clipKind} clip
                </div>
              ) : (
                <div className="flex h-14 w-24 shrink-0 items-center justify-center rounded-md border border-dashed border-zinc-800 text-[10px] text-zinc-600">
                  no image
                </div>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="font-medium text-zinc-200 group-hover:text-white">
                    {l.challengeTitle}
                  </span>
                  {showBenchmark && (
                    <span
                      className="text-xs"
                      style={{ color: l.benchmarkColor ?? "rgb(113 113 122)" }}
                    >
                      {l.benchmarkTitle}
                    </span>
                  )}
                  <span className="ml-auto text-xs text-zinc-400">{l.lastAddedLabel}</span>
                </div>

                <div className="mt-0.5 text-[11px] text-zinc-500">
                  {l.models.length} model{l.models.length !== 1 ? "s" : ""} · {l.done} finished
                  {l.failed > 0 && ` · ${l.failed} failed`}
                  {l.queued > 0 && ` · ${l.queued} queued`}
                  {l.startedLabel && ` · started ${l.startedLabel}`}
                </div>

                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                  {orderModels(l.models, highlightModel)
                    .slice(0, BADGE_LIMIT)
                    .map((m) => (
                      <ModelBadge key={m} model={m} highlighted={m === highlightModel} />
                    ))}
                  {l.models.length > BADGE_LIMIT && (
                    <span className="text-[11px] text-zinc-500">
                      +{l.models.length - BADGE_LIMIT} more
                    </span>
                  )}
                </div>
              </div>
            </Link>
          </li>
        ))}
      </ul>

      {hidden > 0 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-zinc-800 py-2 text-xs text-zinc-500 hover:border-zinc-700 hover:text-zinc-300 transition-colors"
        >
          {expanded ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" /> Show fewer
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" /> Show {hidden} more
            </>
          )}
        </button>
      )}
    </section>
  );
}
