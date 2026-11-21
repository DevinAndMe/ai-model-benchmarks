"use client";

// Paging and "Jump to" for a restored round (page.tsx does the selecting).
//
// A round keeps gaining columns for months; the umbrella round had 26 by
// 2026-10-27, and finding one model meant scrolling a 12,000 px page. So:
//
// - pages of PAGE_SIZE, newest first (`?page=N`), instead of "load older"
//   growing the page;
// - a sticky row with a chip per model in the round. A chip on this page
//   scrolls to its column and flashes it; a chip on another page navigates there
//   with `?focus=<model>`, which picks the right page server-side and scrolls on
//   load;
// - "Pick models": tick chips, then show exactly those (`?models=a,b`).

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, History, ListChecks, X } from "lucide-react";
import { ModelBadge } from "@/components/ModelBadge";
import type { RestoredSession } from "./arenaShared";

/** The DOM id of a result column, shared with ArenaView's grid. */
export const columnDomId = (model: string) => `arena-col-${model.replace(/[^A-Za-z0-9_-]/g, "_")}`;

function flashColumn(model: string) {
  const el = document.getElementById(columnDomId(model));
  if (!el) return false;
  el.scrollIntoView({ behavior: "smooth", block: "start" });
  el.animate(
    [
      { boxShadow: "0 0 0 4px rgba(251, 191, 36, 0.95)" },
      { boxShadow: "0 0 0 4px rgba(251, 191, 36, 0.95)", offset: 0.6 },
      { boxShadow: "0 0 0 0 rgba(251, 191, 36, 0)" },
    ],
    { duration: 2200, easing: "ease-out" }
  );
  return true;
}

export function SessionPager({
  session,
  arenaHref,
  onPage,
  allowShowAll = true,
}: {
  session: RestoredSession;
  arenaHref: string;
  /** Models whose columns are on this page. */
  onPage: Set<string>;
  /** Off on the public site, which loads at most one page of columns per
      request (page.tsx, PUBLIC_MAX_COLUMNS). */
  allowShowAll?: boolean;
}) {
  const w = session.window;
  const lowpri = w.showLowPriority ? "&lowpri=1" : "";
  const base = `${arenaHref}?session=${encodeURIComponent(session.id)}${lowpri}`;
  // The toggle keeps a pick or "all", but resets the page: the page numbers shift.
  const keep = w.picked
    ? `&models=${w.picked.map(encodeURIComponent).join(",")}`
    : w.limit === null
      ? "&show=all"
      : "";
  const lowToggleHref = `${arenaHref}?session=${encodeURIComponent(session.id)}${keep}${w.showLowPriority ? "" : "&lowpri=1"}`;
  const lowCount = w.lowPriorityHidden.length;
  const [picking, setPicking] = useState(false);
  const [picks, setPicks] = useState<Set<string>>(() => new Set(w.picked ?? []));

  // ?focus=<model>: scroll once the columns have laid out.
  useEffect(() => {
    if (!w.focus) return;
    const t = window.setTimeout(() => flashColumn(w.focus!), 400);
    return () => window.clearTimeout(t);
  }, [w.focus]);

  const btn =
    "inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800/60 px-2.5 py-1 text-sm text-zinc-200 hover:bg-zinc-700";
  const pageLink = (p: number) => `${base}&page=${p}`;

  let summary: string;
  if (w.picked) summary = `Showing ${w.picked.length} picked of ${w.totalModels} models`;
  else if (w.limit === null) summary = `All ${w.totalModels} models`;
  else if (w.page !== null) {
    const first = (w.page - 1) * w.pageSize + 1;
    const last = Math.min(w.page * w.pageSize, w.totalModels);
    summary = `Page ${w.page} of ${w.pages} · models ${first}–${last} of ${w.totalModels}, newest first`;
  } else summary = `The ${w.limit} newest of ${w.totalModels} models`;

  const togglePick = (m: string) =>
    setPicks((prev) => {
      const next = new Set(prev);
      if (next.has(m)) next.delete(m);
      else next.add(m);
      return next;
    });

  return (
    <div className="sticky top-14 z-30 mb-4 rounded-lg border border-amber-400/40 bg-zinc-950/95 px-3 py-2 shadow-lg backdrop-blur">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <History className="h-5 w-5 shrink-0 text-amber-300" />
        <span className="text-sm font-semibold text-amber-100">{summary}</span>

        {w.page !== null && w.pages > 1 && (
          <div className="flex items-center gap-1">
            {w.page > 1 ? (
              <Link href={pageLink(w.page - 1)} className={btn} title="Newer models">
                <ChevronLeft className="h-4 w-4" /> Newer
              </Link>
            ) : (
              <span className={`${btn} opacity-40`}>
                <ChevronLeft className="h-4 w-4" /> Newer
              </span>
            )}
            {Array.from({ length: w.pages }, (_, i) => i + 1).map((p) =>
              p === w.page ? (
                <span key={p} className="rounded-md bg-amber-400/20 px-2.5 py-1 text-sm font-bold text-amber-100">
                  {p}
                </span>
              ) : (
                <Link key={p} href={pageLink(p)} className={btn}>
                  {p}
                </Link>
              )
            )}
            {w.page < w.pages ? (
              <Link href={pageLink(w.page + 1)} className={btn} title="Older models">
                Older <ChevronRight className="h-4 w-4" />
              </Link>
            ) : (
              <span className={`${btn} opacity-40`}>
                Older <ChevronRight className="h-4 w-4" />
              </span>
            )}
          </div>
        )}

        <div className="ml-auto flex items-center gap-2">
          {(lowCount > 0 || w.showLowPriority) && (
            <Link
              href={lowToggleHref}
              className="inline-flex items-center gap-1.5 text-xs text-zinc-300 hover:text-white"
              title={
                lowCount
                  ? `Hidden: ${w.lowPriorityHidden.join(", ")}`
                  : "Hide low-priority models again (stealth, beam, flint, pareto, nemotron…)"
              }
            >
              <input type="checkbox" readOnly checked={w.showLowPriority} className="h-3.5 w-3.5 accent-amber-400" />
              {w.showLowPriority ? "Low-priority models shown" : `Show ${lowCount} low-priority`}
            </Link>
          )}
          {(w.picked || w.limit === null) && (
            <Link href={base} className={btn}>
              Back to pages
            </Link>
          )}
          {allowShowAll && w.limit !== null && !w.picked && (
            <Link href={`${base}&show=all`} className={btn}>
              All {w.totalModels}
            </Link>
          )}
          {picking ? (
            <>
              {picks.size > 0 ? (
                <Link
                  href={`${base}&models=${[...picks].map(encodeURIComponent).join(",")}`}
                  className="inline-flex items-center gap-1 rounded-md border border-amber-400/60 bg-amber-400/20 px-2.5 py-1 text-sm font-semibold text-amber-100 hover:bg-amber-400/30"
                >
                  Show {picks.size} picked
                </Link>
              ) : (
                <span className="text-xs text-zinc-400">tick models below</span>
              )}
              <button type="button" onClick={() => setPicking(false)} className={btn} title="Stop picking">
                <X className="h-4 w-4" />
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setPicking(true)} className={btn}>
              <ListChecks className="h-4 w-4" /> Pick models
            </button>
          )}
        </div>
      </div>

      {/* One chip per model in the round, newest first. Single line, scrolls
          sideways, so the sticky bar stays short. */}
      <div className="mt-2 flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-color:rgb(82_82_91)_transparent] [scrollbar-width:thin]">
        <span className="shrink-0 text-[11px] uppercase tracking-wide text-zinc-500">
          {picking ? "Pick" : "Jump to"}
        </span>
        {w.models.map(({ model, page }) => {
          const here = onPage.has(model);
          const chip = (
            <span className={`inline-flex items-center gap-1 ${here || picking ? "" : "opacity-50"}`}>
              {picking && (
                <input type="checkbox" readOnly checked={picks.has(model)} className="h-3 w-3 accent-amber-400" />
              )}
              <ModelBadge model={model} />
              {!here && !picking && w.page !== null && (
                <span className="text-[10px] text-zinc-500">p{page}</span>
              )}
            </span>
          );
          if (picking) {
            return (
              <button key={model} type="button" onClick={() => togglePick(model)} className="shrink-0">
                {chip}
              </button>
            );
          }
          return here ? (
            <button
              key={model}
              type="button"
              onClick={() => flashColumn(model)}
              className="shrink-0"
              title="Scroll to this column"
            >
              {chip}
            </button>
          ) : (
            <Link
              key={model}
              href={`${base}&focus=${encodeURIComponent(model)}`}
              className="shrink-0"
              title={w.page !== null ? `On page ${page}` : "Not loaded: open it"}
            >
              {chip}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
