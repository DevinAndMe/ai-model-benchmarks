"use client";

// "Recent Round Reviews" — the newest judge decks, three at a time, styled like
// RecentArenaLineups. On the home page with a link to /reviews; on /reviews
// itself every row is shown. Loader and field notes: src/lib/recentRoundReviews.ts.

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronUp, Gavel, Trophy } from "lucide-react";

import { ModelBadge } from "@/components/ModelBadge";
// Type-only, so the loader's Prisma import never follows it into the client bundle.
import type { RoundReviewCard } from "@/lib/recentRoundReviews";

const COLLAPSED = 3;
const BADGE_LIMIT = 8;

const STATUS_STYLE: Record<string, string> = {
  queued: "bg-amber-500/15 text-amber-300",
  running: "bg-sky-500/15 text-sky-300",
  failed: "bg-rose-500/15 text-rose-300",
};

export function RecentRoundReviews({
  reviews,
  /** Show every row with no expander (the /reviews page). */
  showAll = false,
  /** Link under the heading to the full list. */
  allHref,
}: {
  reviews: RoundReviewCard[];
  showAll?: boolean;
  allHref?: string;
}) {
  const [expanded, setExpanded] = useState(false);

  if (reviews.length === 0) return null;

  const open = showAll || expanded;
  const shown = open ? reviews : reviews.slice(0, COLLAPSED);
  const hidden = reviews.length - COLLAPSED;

  return (
    <section className="mb-10">
      <div className="mb-3 flex items-baseline gap-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Gavel className="h-4 w-4 text-amber-400" />
          Recent Round Reviews
        </h2>
        <span className="text-xs text-zinc-500">
          {showAll ? "newest first, queued and failed included" : "finished decks, newest first"}
        </span>
        {allHref && (
          <Link href={allHref} className="ml-auto text-xs text-zinc-400 hover:text-zinc-200">
            All reviews →
          </Link>
        )}
      </div>

      <ul className="space-y-2">
        {shown.map((r) => (
          <li
            key={r.id}
            className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3 transition-colors hover:border-zinc-700"
          >
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <Link
                href={r.deckHref ?? r.roundHref}
                className="font-medium text-zinc-200 hover:text-white hover:underline"
              >
                {r.challengeTitle}
              </Link>
              <span className="text-xs" style={{ color: r.benchmarkColor ?? "rgb(113 113 122)" }}>
                {r.benchmarkTitle}
              </span>
              {r.status !== "completed" && (
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                    STATUS_STYLE[r.status] ?? "bg-zinc-800 text-zinc-300"
                  }`}
                >
                  {r.status}
                </span>
              )}
              <span className="ml-auto text-xs text-zinc-400">{r.createdLabel}</span>
            </div>

            <div className="mt-0.5 text-[11px] text-zinc-500">
              {r.models.length} model{r.models.length !== 1 ? "s" : ""} judged by{" "}
              {r.judgeModel.split("/").pop()}
              {r.costUsd > 0 && ` · $${r.costUsd.toFixed(4)}`}
              {" · "}
              {r.deckHref && (
                <>
                  <Link href={r.deckHref} className="text-zinc-400 hover:text-zinc-200 hover:underline">
                    open deck
                  </Link>
                  {" · "}
                </>
              )}
              <Link href={r.roundHref} className="text-zinc-400 hover:text-zinc-200 hover:underline">
                open round
              </Link>
            </div>

            {r.hookLine && <p className="mt-1 text-sm italic text-zinc-300">“{r.hookLine}”</p>}
            {r.status === "failed" && r.errorMessage && (
              <p className="mt-1 line-clamp-2 text-xs text-rose-300/80">{r.errorMessage}</p>
            )}

            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              {r.ranked && <Trophy className="h-3.5 w-3.5 text-amber-400" aria-label="judge's ranking, best first" />}
              {r.models.slice(0, BADGE_LIMIT).map((m, i) => (
                <span key={m} className="inline-flex items-center gap-0.5">
                  {r.ranked && <span className="text-[10px] text-zinc-500">{i + 1}.</span>}
                  <ModelBadge model={m} />
                </span>
              ))}
              {r.models.length > BADGE_LIMIT && (
                <span className="text-[11px] text-zinc-500">+{r.models.length - BADGE_LIMIT} more</span>
              )}
            </div>
          </li>
        ))}
      </ul>

      {!showAll && hidden > 0 && (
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
