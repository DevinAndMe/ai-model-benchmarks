"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { unblindProse } from "@/lib/roundReview";

// The Round Review deck — phase 2 of 20260808_META_EVALUATION_AND_ROUND_SLIDESHOW.md.
//
// Why a slideshow and not the scrolling panel: the dashboard is read off a
// 1080p stream. A single screen carrying every finding at once is unreadable at
// that resolution and forces the host to scroll while talking, which is the
// pacing failure the whole feature exists to prevent. Here one slide carries
// one point, full-bleed, advanced by hand — so the segment is "next, next,
// next" and the viewer's eye always knows where to be.
//
// Two rules inherited from the design doc, both load-bearing:
//
//   • **Numbers come from the database, never from the judge** (§2.2). The
//     judge's slide schema has no field for a duration, a token count or a
//     cost, so there is nothing to hallucinate into. The bars below are drawn
//     from DeckStat, which comes off the Run rows. A confidently wrong token
//     count on screen damages the one thing this channel sells.
//   • **It deliberately breaks the app's dark zinc palette** (§6.2). This is a
//     diegetic object — the deck shown to camera — not app chrome. Paper
//     ground, ink type, generous scale.
//
// The chart colors are the validated categorical slots 1 and 2 (blue/orange)
// from the dataviz palette, checked against this paper surface: CVD separation
// ΔE 24.7, normal-vision ΔE 33.6. Orange sits at 2.99:1 contrast, just under
// the 3:1 bar, which obligates visible labels — every segment is directly
// labelled with its value, which is also how the tokens split stays readable
// without relying on color alone.

const PAPER = "#faf7f0";
const INK = "#1c1a17";
const INK_SOFT = "#57534e";
const RULE = "#d9d2c4";
const SERIES_1 = "#2a78d6";
const SERIES_2 = "#eb6834";

/** One entrant's measured numbers, straight off the Run row. */
export type DeckStat = {
  model: string;
  durationMs: number | null;
  costUsd: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  score: number | null;
};

export type Slide = {
  type: string;
  aside?: string;
  heading?: string;
  sub?: string;
  entrant?: string;
  quote?: string;
  what?: string;
  points?: string[];
};

type RankEntry = { entrant: string; note: string };

function shortModel(id: string): string {
  const slash = id.indexOf("/");
  return slash === -1 ? id : id.slice(slash + 1);
}

function fmtDuration(ms: number | null): string {
  if (ms == null) return "—";
  return `${(ms / 1000).toFixed(1)}s`;
}

function fmtCost(usd: number | null): string {
  if (usd == null) return "—";
  // Sub-cent costs are common and $0.00 would read as free.
  return usd < 0.01 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(3)}`;
}

function fmtTokens(n: number | null): string {
  if (n == null) return "—";
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

/**
 * A horizontal bar row.
 *
 * Bars are anchored to a common baseline with a 4px rounded data-end, the value
 * is direct-labelled rather than left to a gridline, and rows carry a 2px gap.
 * A single measure per slide means one hue and no legend — the heading names
 * what is being measured.
 */
function Bars({
  rows,
  color = SERIES_1,
}: {
  rows: Array<{ label: string; value: number | null; display: string }>;
  color?: string;
}) {
  const max = Math.max(...rows.map((r) => r.value ?? 0), 0) || 1;
  return (
    <div className="flex flex-col gap-[6px]">
      {rows.map((row) => (
        <div key={row.label} className="flex items-center gap-5">
          <div
            className="w-[280px] shrink-0 truncate text-right text-[26px] font-medium"
            style={{ color: INK }}
            title={row.label}
          >
            {row.label}
          </div>
          <div className="relative h-[42px] flex-1">
            <div
              className="h-full rounded-r-[4px] transition-[width] duration-500"
              style={{
                width: `${Math.max(((row.value ?? 0) / max) * 100, row.value ? 1.5 : 0)}%`,
                background: color,
              }}
            />
            <span
              className="absolute inset-y-0 flex items-center pl-4 text-[24px] font-semibold tabular-nums"
              style={{
                left: `${Math.max(((row.value ?? 0) / max) * 100, row.value ? 1.5 : 0)}%`,
                color: INK,
              }}
            >
              {row.display}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Stacked input/output token bars.
 *
 * Two segments, so this one carries a legend as well as direct labels — never
 * color alone. The 2px gap between segments is the surface spacer that keeps
 * the boundary readable when the two fills touch.
 */
function TokenBars({ stats }: { stats: DeckStat[] }) {
  const total = (s: DeckStat) => (s.inputTokens ?? 0) + (s.outputTokens ?? 0);
  const max = Math.max(...stats.map(total), 0) || 1;

  return (
    <div>
      <div className="mb-5 flex items-center gap-7 text-[22px]" style={{ color: INK_SOFT }}>
        <span className="flex items-center gap-2.5">
          <span className="h-4 w-4 rounded-sm" style={{ background: SERIES_1 }} /> Prompt in
        </span>
        <span className="flex items-center gap-2.5">
          <span className="h-4 w-4 rounded-sm" style={{ background: SERIES_2 }} /> Answer out
        </span>
      </div>
      <div className="flex flex-col gap-[6px]">
        {stats.map((s) => {
          const inPct = ((s.inputTokens ?? 0) / max) * 100;
          const outPct = ((s.outputTokens ?? 0) / max) * 100;
          return (
            <div key={s.model} className="flex items-center gap-5">
              <div
                className="w-[280px] shrink-0 truncate text-right text-[26px] font-medium"
                style={{ color: INK }}
              >
                {shortModel(s.model)}
              </div>
              <div className="relative h-[42px] flex-1">
                <div className="flex h-full gap-[2px]">
                  <div style={{ width: `${inPct}%`, background: SERIES_1 }} />
                  <div
                    className="rounded-r-[4px]"
                    style={{ width: `${outPct}%`, background: SERIES_2 }}
                  />
                </div>
                <span
                  className="absolute inset-y-0 flex items-center pl-4 text-[24px] font-semibold tabular-nums"
                  style={{ left: `${inPct + outPct}%`, color: INK }}
                >
                  {fmtTokens(s.inputTokens)} / {fmtTokens(s.outputTokens)}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SlideFrame({
  heading,
  children,
}: {
  heading?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex h-full w-full flex-col justify-center px-24 py-16">
      {heading && (
        <h2
          className="mb-10 shrink-0 text-[54px] font-bold leading-[1.1] tracking-tight"
          style={{ color: INK }}
        >
          {heading}
        </h2>
      )}
      <div className="min-h-0">{children}</div>
    </div>
  );
}

/**
 * Normalise the judge's slides into what actually gets shown.
 *
 * The stat slides are *ours*, not the judge's: it may omit them, order them
 * oddly or emit two, but they're the backbone of the segment and the numbers
 * are ours regardless. So speed/spend/tokens are guaranteed to exist exactly
 * once, in that order, right after the title. Everything else keeps the judge's
 * ordering, which is the part it is actually qualified to decide.
 */
function buildDeck(judgeSlides: Slide[]): Slide[] {
  const narrative = judgeSlides.filter(
    (s) => s.type !== "speed" && s.type !== "spend" && s.type !== "tokens"
  );
  const title = narrative.find((s) => s.type === "title");
  const rest = narrative.filter((s) => s !== title);

  const stats: Slide[] = [
    { type: "speed", heading: "How long each answer took" },
    { type: "spend", heading: "What each answer cost" },
    { type: "tokens", heading: "Tokens in and out" },
  ];

  return [...(title ? [title] : []), ...stats, ...rest];
}

export function RoundReviewDeck({
  slides: judgeSlides,
  stats,
  ranking,
  blindMap,
  hookLine,
  challengeTitle,
  judgeModel,
  operatorNote,
  rankingLocked,
  onClose,
}: {
  slides: Slide[];
  stats: DeckStat[];
  ranking: RankEntry[];
  blindMap: Record<string, string>;
  hookLine: string | null;
  challengeTitle: string;
  judgeModel: string;
  operatorNote: string | null;
  /** Ranking not yet earned — the podium slide stays sealed. See §2.6. */
  rankingLocked: boolean;
  onClose: () => void;
}) {
  const deck = useMemo(() => buildDeck(judgeSlides), [judgeSlides]);
  const [i, setI] = useState(0);

  const nameFor = useCallback(
    (entrant?: string) =>
      entrant && blindMap[entrant] ? shortModel(blindMap[entrant]) : `Entrant ${entrant ?? "?"}`,
    [blindMap]
  );
  const prose = useCallback(
    (text: string) => unblindProse(text, blindMap, shortModel),
    [blindMap]
  );

  const go = useCallback(
    (delta: number) => setI((prev) => Math.min(Math.max(prev + delta, 0), deck.length - 1)),
    [deck.length]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === " " || e.key === "PageDown") {
        e.preventDefault();
        go(1);
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        go(-1);
      } else if (e.key === "Escape") {
        e.preventDefault();
        // Stop the modal underneath from closing too — the deck is a layer
        // above it and Escape should peel off one layer at a time.
        e.stopPropagation();
        onClose();
      }
    };
    // Capture phase for the same reason: the modal's own Escape handler is
    // bound on window and would otherwise fire first.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [go, onClose]);

  const slide = deck[i];
  if (!slide) return null;

  const byModel = new Map(stats.map((s) => [s.model, s]));
  const ordered = ranking
    .map((r) => ({ rank: r, model: blindMap[r.entrant], stat: byModel.get(blindMap[r.entrant]) }))
    .filter((r) => r.model);

  function body() {
    switch (slide.type) {
      case "title":
        return (
          <div className="flex h-full flex-col justify-center px-24">
            <p className="mb-6 text-[26px] uppercase tracking-[0.2em]" style={{ color: INK_SOFT }}>
              {challengeTitle}
            </p>
            <h1
              className="text-[76px] font-bold leading-[1.05] tracking-tight"
              style={{ color: INK }}
            >
              {slide.heading || hookLine || "Round review"}
            </h1>
            {(slide.sub || hookLine) && slide.heading !== hookLine && (
              <p className="mt-8 max-w-5xl text-[32px] leading-snug" style={{ color: INK_SOFT }}>
                {prose(slide.sub || hookLine || "")}
              </p>
            )}
            <p className="mt-12 text-[22px]" style={{ color: INK_SOFT }}>
              Reviewed by {shortModel(judgeModel)} · names hidden during judging
            </p>
          </div>
        );

      case "speed":
        return (
          <SlideFrame heading={slide.heading || "How long each answer took"}>
            <Bars
              rows={[...stats]
                .sort((a, b) => (a.durationMs ?? Infinity) - (b.durationMs ?? Infinity))
                .map((s) => ({
                  label: shortModel(s.model),
                  value: s.durationMs,
                  display: fmtDuration(s.durationMs),
                }))}
            />
          </SlideFrame>
        );

      case "spend":
        return (
          <SlideFrame heading={slide.heading || "What each answer cost"}>
            <Bars
              rows={[...stats]
                .sort((a, b) => (a.costUsd ?? 0) - (b.costUsd ?? 0))
                .map((s) => ({
                  label: shortModel(s.model),
                  value: s.costUsd,
                  display: fmtCost(s.costUsd),
                }))}
            />
          </SlideFrame>
        );

      case "tokens":
        return (
          <SlideFrame heading={slide.heading || "Tokens in and out"}>
            <TokenBars
              stats={[...stats].sort(
                (a, b) =>
                  (a.inputTokens ?? 0) + (a.outputTokens ?? 0) -
                  ((b.inputTokens ?? 0) + (b.outputTokens ?? 0))
              )}
            />
          </SlideFrame>
        );

      case "quote":
        return (
          <SlideFrame heading={slide.heading}>
            <blockquote
              className="border-l-[6px] pl-10 text-[44px] font-medium leading-[1.25]"
              style={{ borderColor: SERIES_1, color: INK }}
            >
              “{slide.quote}”
            </blockquote>
            <p className="mt-8 pl-10 text-[28px]" style={{ color: INK_SOFT }}>
              — {nameFor(slide.entrant)}
            </p>
          </SlideFrame>
        );

      case "faceplant":
        return (
          <SlideFrame heading={slide.heading || "Where it went wrong"}>
            <p className="mb-8 text-[38px] font-semibold" style={{ color: SERIES_2 }}>
              {nameFor(slide.entrant)}
            </p>
            <p className="max-w-6xl text-[34px] leading-snug" style={{ color: INK }}>
              {prose(slide.what || "")}
            </p>
            {slide.quote && (
              <blockquote
                className="mt-8 border-l-[6px] pl-8 text-[27px] italic leading-snug"
                style={{ borderColor: RULE, color: INK_SOFT }}
              >
                “{slide.quote}”
              </blockquote>
            )}
          </SlideFrame>
        );

      case "watchout":
        return (
          <SlideFrame heading={slide.heading || "Worth a look"}>
            <ul className="space-y-7">
              {(slide.points ?? []).map((p, n) => (
                <li key={n} className="flex gap-6 text-[34px] leading-snug" style={{ color: INK }}>
                  <span className="shrink-0 font-bold" style={{ color: SERIES_1 }}>
                    {n + 1}
                  </span>
                  <span>{prose(p)}</span>
                </li>
              ))}
            </ul>
          </SlideFrame>
        );

      case "podium":
        if (rankingLocked) {
          return (
            <SlideFrame heading="The judge's ranking">
              <p className="max-w-5xl text-[34px] leading-snug" style={{ color: INK_SOFT }}>
                Sealed until every column has your score. The judge&apos;s ranking is a
                prediction, and reading it first would anchor yours.
              </p>
            </SlideFrame>
          );
        }
        return (
          <SlideFrame heading={slide.heading || "The judge's ranking"}>
            <ol className="space-y-4">
              {ordered.map((r, n) => (
                <li key={r.model} className="flex items-baseline gap-6">
                  <span
                    className="w-12 shrink-0 text-[38px] font-bold tabular-nums"
                    style={{ color: INK_SOFT }}
                  >
                    {n + 1}
                  </span>
                  <div className="min-w-0">
                    <span className="text-[36px] font-semibold" style={{ color: INK }}>
                      {shortModel(r.model!)}
                    </span>
                    {r.stat?.score != null && (
                      <span className="ml-4 text-[26px]" style={{ color: INK_SOFT }}>
                        you scored {r.stat.score}
                      </span>
                    )}
                    <p className="text-[25px] leading-snug" style={{ color: INK_SOFT }}>
                      {prose(r.rank.note)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </SlideFrame>
        );

      case "verdict":
        return (
          <SlideFrame>
            <h2
              className="max-w-6xl text-[58px] font-bold leading-[1.12] tracking-tight"
              style={{ color: INK }}
            >
              {prose(slide.heading || "")}
            </h2>
            {slide.sub && (
              <p className="mt-8 max-w-5xl text-[32px] leading-snug" style={{ color: INK_SOFT }}>
                {prose(slide.sub)}
              </p>
            )}
          </SlideFrame>
        );

      default:
        return (
          <SlideFrame heading={slide.heading}>
            <p className="text-[32px]" style={{ color: INK }}>
              {prose(slide.sub || slide.what || "")}
            </p>
          </SlideFrame>
        );
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex flex-col" style={{ background: PAPER }}>
      {/* Top rule: where you are, and the way out. Kept thin — the slide is the
          content and chrome should not compete with it on camera. */}
      <div
        className="flex shrink-0 items-center justify-between border-b px-10 py-4"
        style={{ borderColor: RULE }}
      >
        <span className="text-[19px] tracking-wide" style={{ color: INK_SOFT }}>
          Round review · {challengeTitle}
        </span>
        <div className="flex items-center gap-6">
          <span className="text-[19px] tabular-nums" style={{ color: INK_SOFT }}>
            {i + 1} / {deck.length}
          </span>
          <button
            onClick={onClose}
            title="Close (Esc)"
            className="rounded-md p-1.5 hover:bg-black/5"
            style={{ color: INK_SOFT }}
          >
            <X className="h-6 w-6" />
          </button>
        </div>
      </div>

      {/* The host's correction rides along on every slide when there is one. On
          a stream the viewer may join at any slide, so a correction that only
          appeared on slide 1 would be missed by most of the audience. */}
      {operatorNote && (
        <div
          className="shrink-0 border-b px-10 py-3 text-[21px] leading-snug"
          style={{ borderColor: RULE, background: "#fff8e6", color: INK }}
        >
          <span className="font-semibold">Correction from the host: </span>
          {operatorNote}
        </div>
      )}

      <div className="min-h-0 flex-1">{body()}</div>

      {/* The aside is the line to say out loud, not part of the slide's own
          text — kept visually subordinate for exactly that reason. */}
      <div
        className="flex shrink-0 items-center justify-between gap-8 border-t px-10 py-5"
        style={{ borderColor: RULE }}
      >
        <p className="min-w-0 flex-1 text-[23px] italic leading-snug" style={{ color: INK_SOFT }}>
          {slide.aside ? prose(slide.aside) : ""}
        </p>
        <div className="flex shrink-0 items-center gap-3">
          <button
            onClick={() => go(-1)}
            disabled={i === 0}
            className="rounded-lg border px-5 py-3 disabled:opacity-30"
            style={{ borderColor: RULE, color: INK }}
          >
            <ChevronLeft className="h-7 w-7" />
          </button>
          <button
            onClick={() => go(1)}
            disabled={i === deck.length - 1}
            className="rounded-lg border px-5 py-3 disabled:opacity-30"
            style={{ borderColor: RULE, color: INK }}
          >
            <ChevronRight className="h-7 w-7" />
          </button>
        </div>
      </div>
    </div>
  );
}
