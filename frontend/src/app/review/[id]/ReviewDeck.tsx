"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, ArrowLeft } from "lucide-react";
import { unblindProse, type DeckStat, type ReviewRankEntry, type ReviewSlide } from "@/lib/roundReview";
import {
  CHART,
  COLORS,
  CONTENT_W,
  PAD_X,
  PAD_Y,
  STAGE_H,
  STAGE_W,
  TYPE,
  shortModel,
  type LineupEntry,
} from "./deckTheme";
import { InkBar, InkBox, InkCircleNum, InkRule, InkUnderline, InkVRule } from "./ink";

// The Round Review deck. Design: 20260808_META_EVALUATION_AND_ROUND_SLIDESHOW.md
// §6.2, redesigned per 20260809_ROUND_REVIEW_DECK_REDESIGN_HANDOFF.md §3.
//
// Four things here are decisions rather than styling, and each has cost a bug or
// an on-camera failure at least once:
//
//   • **A paper sheet on a black ground, not a light full-screen takeover.** The
//     deck is read off a dark stream; filling the viewport with #faf7f0 is a
//     flash-bang. Confining the light to a floating sheet also keeps the
//     validated chart surface intact — the palette was checked against the paper
//     colour, and the paper colour is still what the bars sit on.
//
//   • **A fixed 1920×1080 stage, scaled to fit.** The host works in a ~1500px
//     window and streams at 1080p. Authoring responsively would mean tuning a
//     layout at one size and broadcasting it at another; authoring at exactly
//     stream resolution makes the operator's window a true preview, and makes
//     the charts drawable at exact pixel coordinates.
//
//   • **Numbers come from the database, never from the judge** (§2.2). Every bar
//     below is drawn from DeckStat, off the Run rows. buildDeck() guarantees the
//     stat slides exist exactly once whatever the judge emitted.
//
//   • **The judge is a contestant, not an oracle** (§3.3). The type scale in
//     deckTheme.ts assigns sizes by *who is speaking*: the deck's largest tier
//     is reserved for things the dashboard can prove, and every slide carrying
//     the judge's own claims is stamped with whose read it is. A judging error
//     must never be the most authoritative thing on screen — which is exactly
//     what the old title slide did by setting the hook line at 76px.
//
// The aside — the line the host says out loud — deliberately lives on the black
// chrome *outside* the sheet, where a crop to the sheet will not catch it. The
// host's correction does the opposite and rides on the paper on every slide: a
// viewer joining mid-segment must meet the correction before the claim it
// corrects, so it has to be inside whatever the audience sees.

// ─── Small utilities ────────────────────────────────────────────────────────

/** useLayoutEffect that does not warn during SSR. */
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Layout size of an element, in stage pixels.
 *
 * `offsetWidth`/`offsetHeight` rather than `getBoundingClientRect()` on purpose:
 * the whole stage sits under a CSS `transform: scale()`, which rects report but
 * offsets do not. The drawn SVG underneath has to be sized in the same
 * coordinate space as the text it decorates, which is the unscaled one.
 */
function useMeasure<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useIsoLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setSize({ w: el.offsetWidth, h: el.offsetHeight });
    update();
    // Also catches the reflow when the webfont swaps in — an underline measured
    // against the fallback face would sit short of the text it underlines.
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

function fmtDuration(ms: number | null): string {
  if (ms == null) return "—";
  return `${(ms / 1000).toFixed(1)}s`;
}

function fmtCost(usd: number | null): string {
  if (usd == null) return "—";
  // Sub-cent costs are the common case and "$0.00" would read as free.
  return usd < 0.01 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(3)}`;
}

function fmtTokens(n: number | null): string {
  if (n == null) return "—";
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

// ─── Drawn text decorations ─────────────────────────────────────────────────

/** Display-face text with a hand-drawn underline sized to the text. */
function Underlined({
  children,
  seed,
  size,
  color = COLORS.ink,
}: {
  children: React.ReactNode;
  seed: string;
  size: number;
  color?: string;
}) {
  const [ref, { w }] = useMeasure<HTMLSpanElement>();
  return (
    <span style={{ display: "inline-block" }}>
      <span
        ref={ref}
        style={{
          display: "block",
          fontFamily: "var(--deck-display)",
          fontWeight: 800,
          fontSize: size,
          lineHeight: 1.08,
          color: COLORS.ink,
        }}
      >
        {children}
      </span>
      {w > 0 && <InkUnderline width={w} seed={seed} color={color} />}
    </span>
  );
}

/** A block wrapped in a hand-drawn box, sized to whatever it contains. */
function Boxed({
  children,
  seed,
  color,
  fill,
}: {
  children: React.ReactNode;
  seed: string;
  color: string;
  fill?: string;
}) {
  const [ref, { w, h }] = useMeasure<HTMLDivElement>();
  return (
    <div style={{ position: "relative" }}>
      {w > 0 && h > 0 && (
        <div style={{ position: "absolute", inset: 0 }}>
          <InkBox width={w} height={h} seed={seed} color={color} fill={fill} />
        </div>
      )}
      <div ref={ref} style={{ position: "relative" }}>
        {children}
      </div>
    </div>
  );
}

/** Small-caps label — the deck's quietest voice. */
function Label({
  children,
  color = COLORS.inkSoft,
}: {
  children: React.ReactNode;
  color?: string;
}) {
  return (
    <span
      style={{
        fontFamily: "var(--deck-body)",
        fontWeight: 700,
        fontSize: TYPE.label,
        letterSpacing: "0.16em",
        textTransform: "uppercase",
        color,
      }}
    >
      {children}
    </span>
  );
}

// ─── Charts ─────────────────────────────────────────────────────────────────

/**
 * Room kept to the right of the longest bar for its value label.
 *
 * Every bar is direct-labelled and that is not decoration: series 2 sits at
 * 2.90:1 against the textured paper, under the 3:1 non-text contrast bar, so the
 * chart must never require colour alone to be read. Reserving the space here,
 * rather than letting the longest bar reach the full track, is what guarantees
 * the label is always on the sheet — the longest bar is by definition the one
 * whose label would fall off the edge.
 *
 * Sized per chart because the labels differ by a factor of two: "111.9s" is six
 * glyphs, "12.4k / 5.2k" is twelve, and the single value that fits the first
 * clipped the second on the first live render.
 */
const GUTTER_SINGLE = 230;
const GUTTER_SPLIT = 340;
const BAR_H = 40;

type BarRow = { label: string; value: number | null; display: string };

function Bars({
  rows,
  color = COLORS.series1,
  gutter = GUTTER_SINGLE,
}: {
  rows: BarRow[];
  color?: string;
  gutter?: number;
}) {
  const trackW = CHART.trackW - gutter;
  const max = Math.max(...rows.map((r) => r.value ?? 0), 0) || 1;
  const chartH = rows.length * CHART.rowH + (rows.length - 1) * CHART.rowGap;

  return (
    <div style={{ display: "flex", gap: CHART.gap }}>
      <div style={{ width: CHART.labelW, flexShrink: 0 }}>
        {rows.map((row, i) => (
          <div
            key={row.label}
            style={{
              height: CHART.rowH,
              marginBottom: i === rows.length - 1 ? 0 : CHART.rowGap,
              display: "flex",
              alignItems: "center",
              justifyContent: "flex-end",
              fontFamily: "var(--deck-display)",
              fontWeight: 600,
              fontSize: 30,
              color: COLORS.ink,
              whiteSpace: "nowrap",
              overflow: "hidden",
            }}
          >
            {row.label}
          </div>
        ))}
      </div>

      {/* The axis the bars grow from, drawn rather than ruled. */}
      <div style={{ flexShrink: 0, marginLeft: -6 }}>
        <InkVRule height={chartH} seed="axis" />
      </div>

      {/* Explicit height: every bar inside is absolutely positioned, so without
          it this container collapses and the flex row's baseline comes from the
          label column alone. */}
      <div style={{ position: "relative", width: CHART.trackW, height: chartH }}>
        {rows.map((row, i) => {
          const w = Math.max(((row.value ?? 0) / max) * trackW, row.value ? 3 : 0);
          const top = i * (CHART.rowH + CHART.rowGap);
          return (
            <div key={row.label} style={{ position: "absolute", top, height: CHART.rowH, width: "100%" }}>
              <div style={{ position: "absolute", top: (CHART.rowH - BAR_H) / 2 - 3, left: 0 }}>
                <InkBar width={w} height={BAR_H} color={color} seed={`bar-${row.label}-${row.display}`} />
              </div>
              <span
                style={{
                  position: "absolute",
                  left: w + 20,
                  top: 0,
                  height: CHART.rowH,
                  display: "flex",
                  alignItems: "center",
                  fontFamily: "var(--deck-display)",
                  fontWeight: 800,
                  fontSize: TYPE.factValue,
                  color: COLORS.ink,
                  fontVariantNumeric: "tabular-nums",
                  whiteSpace: "nowrap",
                }}
              >
                {row.display}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Stacked prompt-in / answer-out bars.
 *
 * Two series, so this one carries a legend as well as direct labels — but the
 * labels are what actually do the work, for the contrast reason in VALUE_GUTTER
 * above. Never let this become a chart you have to read by colour.
 */
function TokenBars({ stats }: { stats: DeckStat[] }) {
  const trackW = CHART.trackW - GUTTER_SPLIT;
  const total = (s: DeckStat) => (s.inputTokens ?? 0) + (s.outputTokens ?? 0);
  const max = Math.max(...stats.map(total), 0) || 1;
  const chartH = stats.length * CHART.rowH + (stats.length - 1) * CHART.rowGap;

  return (
    <div>
      <div style={{ display: "flex", gap: 40, marginBottom: 26, marginLeft: CHART.labelW + CHART.gap }}>
        {[
          ["Prompt in", COLORS.series1],
          ["Answer out", COLORS.series2],
        ].map(([text, swatch]) => (
          <span key={text} style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <InkBar width={34} height={20} color={swatch} seed={`legend-${text}`} />
            <span
              style={{
                fontFamily: "var(--deck-body)",
                fontWeight: 600,
                fontSize: 24,
                color: COLORS.inkSoft,
              }}
            >
              {text}
            </span>
          </span>
        ))}
      </div>

      <div style={{ display: "flex", gap: CHART.gap }}>
        <div style={{ width: CHART.labelW, flexShrink: 0 }}>
          {stats.map((s, i) => (
            <div
              key={s.model}
              style={{
                height: CHART.rowH,
                marginBottom: i === stats.length - 1 ? 0 : CHART.rowGap,
                display: "flex",
                alignItems: "center",
                justifyContent: "flex-end",
                fontFamily: "var(--deck-display)",
                fontWeight: 600,
                fontSize: 30,
                color: COLORS.ink,
                whiteSpace: "nowrap",
                overflow: "hidden",
              }}
            >
              {shortModel(s.model)}
            </div>
          ))}
        </div>

        <div style={{ flexShrink: 0, marginLeft: -6 }}>
          <InkVRule height={chartH} seed="axis-tokens" />
        </div>

        <div style={{ position: "relative", width: CHART.trackW, height: chartH }}>
          {stats.map((s, i) => {
            const inW = ((s.inputTokens ?? 0) / max) * trackW;
            const outW = ((s.outputTokens ?? 0) / max) * trackW;
            const top = i * (CHART.rowH + CHART.rowGap);
            return (
              <div key={s.model} style={{ position: "absolute", top, height: CHART.rowH, width: "100%" }}>
                <div
                  style={{
                    position: "absolute",
                    top: (CHART.rowH - BAR_H) / 2 - 3,
                    left: 0,
                    display: "flex",
                  }}
                >
                  {/* The input segment gets no end cap: it butts against the
                      output segment, and a drawn cap there would read as a gap
                      rather than as a join. */}
                  <InkBar
                    width={inW}
                    height={BAR_H}
                    color={COLORS.series1}
                    seed={`tin-${s.model}`}
                    capEnd={false}
                  />
                  <div style={{ marginLeft: -10 }}>
                    <InkBar
                      width={outW}
                      height={BAR_H}
                      color={COLORS.series2}
                      seed={`tout-${s.model}`}
                      capStart={false}
                    />
                  </div>
                </div>
                <span
                  style={{
                    position: "absolute",
                    left: inW + outW + 20,
                    top: 0,
                    height: CHART.rowH,
                    display: "flex",
                    alignItems: "center",
                    fontFamily: "var(--deck-display)",
                    fontWeight: 800,
                    fontSize: TYPE.factValue,
                    color: COLORS.ink,
                    fontVariantNumeric: "tabular-nums",
                    whiteSpace: "nowrap",
                  }}
                >
                  {fmtTokens(s.inputTokens)} / {fmtTokens(s.outputTokens)}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ─── Deck assembly ──────────────────────────────────────────────────────────

/**
 * A slide plus the app's own additions.
 *
 * `lineup` and `tokens` are not judge-emitted types — they are absent from
 * SLIDE_TYPES on purpose, so the judge can neither request them nor be blamed
 * for what they say. buildDeck() inserts both.
 */
type DeckSlide = Omit<ReviewSlide, "type"> & {
  type: ReviewSlide["type"] | "tokens" | "lineup";
};

/**
 * Normalise the judge's slides into what actually gets shown.
 *
 * The stat slides are *ours*, not the judge's: it may omit them, order them
 * oddly or emit two, but they are the backbone of the segment and the numbers
 * are ours regardless. So speed/spend/tokens exist exactly once, in that order,
 * right after the title. Everything else keeps the judge's ordering, which is
 * the part it is actually qualified to decide.
 */
function buildDeck(judgeSlides: ReviewSlide[]): DeckSlide[] {
  const narrative = judgeSlides.filter(
    (s) => s.type !== "speed" && s.type !== "spend"
  );
  const title = narrative.find((s) => s.type === "title");
  const rest = narrative.filter((s) => s !== title);

  const ours: DeckSlide[] = [
    // Second slide, before any number: the audience cannot read a chart of
    // "seed-2.0-lite" against "muse-spark-1.1" until somebody has said who made
    // each one. Introductions first, then measurements.
    { type: "lineup", aside: "", heading: "Who is in this round" },
    { type: "speed", aside: "", heading: "How long each answer took" },
    { type: "spend", aside: "", heading: "What each answer cost" },
    { type: "tokens", aside: "", heading: "Tokens in and out" },
  ];

  return [...(title ? [title] : []), ...ours, ...rest];
}

/**
 * Titles for slides whose heading the judge left out.
 *
 * The judge is asked for a heading on most types but is not required to produce
 * one, and an untitled slide on a stream is one the audience has to decode from
 * its body. The stat slides get theirs from buildDeck() regardless — those are
 * ours, not the judge's.
 */
const FALLBACK_HEADING: Record<string, string> = {
  faceplant: "Where it went wrong",
  watchout: "Worth a look",
  podium: "The judge's ranking",
};

/**
 * Who is speaking on this slide, and what the header stamp says.
 *
 * This is the §3.3 authority rule made visible: a viewer can tell the
 * dashboard's own material from one contestant's opinion of another without
 * reading a word of the slide body. Everything the app supplies gets the
 * series-1 blue and names its source; everything the judge wrote is attributed
 * to the judge by name.
 */
function stampFor(type: string, judgeName: string): { text: string; ours: boolean } {
  if (type === "speed" || type === "spend" || type === "tokens") {
    return { text: "Measured · from the run records", ours: true };
  }
  if (type === "lineup") return { text: "From the model catalog", ours: true };
  return { text: `${judgeName}'s read`, ours: false };
}

export function ReviewDeck({
  slides: judgeSlides,
  stats,
  lineup,
  ranking,
  blindMap,
  hookLine,
  challengeTitle,
  judgeModel,
  evidenceMode,
  inputNoun,
  operatorNote,
  rankingLocked,
  arenaHref,
}: {
  slides: ReviewSlide[];
  stats: DeckStat[];
  lineup: LineupEntry[];
  ranking: ReviewRankEntry[];
  blindMap: Record<string, string>;
  hookLine: string | null;
  challengeTitle: string;
  judgeModel: string;
  evidenceMode: string;
  inputNoun: string;
  operatorNote: string | null;
  /** Ranking not yet earned — the podium slide stays sealed. See §2.6. */
  rankingLocked: boolean;
  arenaHref: string;
}) {
  const deck = useMemo(() => buildDeck(judgeSlides), [judgeSlides]);
  const [i, setI] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);

  // Fit the 1920×1080 stage into whatever the window leaves after the chrome.
  // Measured rather than assumed: the operator resizes this window constantly
  // to make room for the webcam and chat.
  useIsoLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const fit = () => {
      const { width, height } = el.getBoundingClientRect();
      if (width > 0 && height > 0) setScale(Math.min(width / STAGE_W, height / STAGE_H));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const go = useCallback(
    (delta: number) => setI((prev) => Math.min(Math.max(prev + delta, 0), deck.length - 1)),
    [deck.length]
  );

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void rootRef.current?.requestFullscreen();
  }, []);

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // No capture phase, no stopPropagation, no Escape handler. The deck used
      // to need all three because it was a layer over a modal; on its own route
      // there is nothing underneath to protect, and Escape belongs to the
      // browser for leaving fullscreen.
      if (e.key === "ArrowRight" || e.key === " " || e.key === "PageDown") {
        e.preventDefault();
        go(1);
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        go(-1);
      } else if (e.key === "Home") {
        e.preventDefault();
        setI(0);
      } else if (e.key === "End") {
        e.preventDefault();
        setI(deck.length - 1);
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, deck.length, toggleFullscreen]);

  const nameFor = useCallback(
    (entrant?: string) =>
      entrant && blindMap[entrant] ? shortModel(blindMap[entrant]) : `Entrant ${entrant ?? "?"}`,
    [blindMap]
  );
  const prose = useCallback(
    (text: string) => unblindProse(text, blindMap, shortModel),
    [blindMap]
  );

  const slide = deck[i];

  const byModel = useMemo(() => new Map(stats.map((s) => [s.model, s])), [stats]);
  const ordered = ranking
    .map((r) => ({ rank: r, model: blindMap[r.entrant], stat: byModel.get(blindMap[r.entrant]) }))
    .filter((r) => r.model);

  if (!slide) return null;

  const judgeName = shortModel(judgeModel);

  // ─── Slide bodies ─────────────────────────────────────────────────────────

  function titleSlide() {
    const evidence =
      evidenceMode === "input-seen"
        ? `Shown the same ${inputNoun} the entrants were`
        : evidenceMode === "input-withheld"
          ? `Could not be shown the ${inputNoun} — its ranking cannot separate a real observation from an invented one`
          : null;

    return (
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", height: "100%" }}>
        <div style={{ marginBottom: 22 }}>
          <Label>Round review</Label>
        </div>

        {/* The largest type in the deck is the thing the dashboard can prove:
            which challenge was run. Not the judge's summary of it. */}
        <Underlined seed={`title-${challengeTitle}`} size={TYPE.factHero}>
          {challengeTitle}
        </Underlined>

        {hookLine && (
          <div style={{ marginTop: 54, maxWidth: 1480 }}>
            <div style={{ marginBottom: 12 }}>
              <Label>{judgeName}&rsquo;s summary</Label>
            </div>
            {/* Attributed, and set below factHero. An earlier version put this
                at 76px as the slide's headline, which made a judging error the
                most authoritative thing on screen — see §3.3. */}
            <p
              style={{
                fontFamily: "var(--deck-body)",
                fontWeight: 600,
                fontSize: TYPE.claimLead,
                lineHeight: 1.28,
                color: COLORS.ink,
                margin: 0,
              }}
            >
              {prose(hookLine)}
            </p>
          </div>
        )}

        <div style={{ marginTop: "auto", paddingTop: 40 }}>
          <p
            style={{
              fontFamily: "var(--deck-body)",
              fontSize: TYPE.claimSmall,
              color: COLORS.inkSoft,
              margin: 0,
              lineHeight: 1.4,
            }}
          >
            Judged by {judgeName}, with the model names hidden.
            {evidence ? ` ${evidence}.` : ""}
          </p>

          {/* The host's note, on the title slide only.
              It used to ride on every slide, on the reasoning that a viewer
              joining mid-segment must meet a correction before the claim it
              corrects (§2.9). In practice that was excessive — the same three
              lines under every chart — and the note is not always a correction
              anyway; often it is just an aside, which is why it is titled as a
              note rather than as one. The trade accepted here is that a late
              joiner may miss it; the host paces the segment and can say it. */}
          {operatorNote && (
            <div style={{ marginTop: 26 }}>
              <Boxed seed="hostnote" color={COLORS.correction} fill={COLORS.correctionWash}>
                <div style={{ padding: "22px 30px" }}>
                  <div style={{ marginBottom: 8 }}>
                    <Label color={COLORS.correction}>Note from the human host</Label>
                  </div>
                  <p
                    style={{
                      fontFamily: "var(--deck-body)",
                      fontSize: TYPE.claimSmall,
                      lineHeight: 1.34,
                      color: COLORS.ink,
                      margin: 0,
                    }}
                  >
                    {operatorNote}
                  </p>
                </div>
              </Boxed>
            </div>
          )}
        </div>
      </div>
    );
  }

  /**
   * Who is in this round, and who made them.
   *
   * The audience meets these entrants as short names on a chart axis. Without
   * this slide, "seed-2.0-lite ran in 60s" is a fact about nothing — a viewer
   * who does not follow the model landscape has no idea it is ByteDance's, or
   * that muse-spark is Meta's. Company first for that reason, then the full
   * OpenRouter tag so the claim is checkable, then the blurb.
   */
  function lineupSlide() {
    // Two columns up to six entrants, three beyond — a nine-model fan-out is a
    // legitimate round and must not spill off the sheet.
    const columns = lineup.length > 6 ? 3 : 2;
    return (
      <div
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(${columns}, 1fr)`,
          columnGap: 48,
          rowGap: 26,
        }}
      >
        {lineup.map((entry) => (
          <div key={entry.model}>
            <Label color={COLORS.series1}>{entry.company || "Unlisted"}</Label>
            <div
              style={{
                fontFamily: "var(--deck-display)",
                fontWeight: 700,
                fontSize: 30,
                lineHeight: 1.15,
                color: COLORS.ink,
                marginTop: 4,
              }}
            >
              {shortModel(entry.model)}
            </div>
            <div
              style={{
                fontFamily: "var(--deck-body)",
                fontSize: 18,
                color: COLORS.inkFaint,
                marginTop: 2,
              }}
            >
              {entry.model}
            </div>
            {entry.description && (
              <p
                style={{
                  fontFamily: "var(--deck-body)",
                  fontSize: 20,
                  lineHeight: 1.34,
                  color: COLORS.inkSoft,
                  margin: "10px 0 0",
                  // OpenRouter's blurb is usually already cut off mid-sentence;
                  // clamping keeps a long one from pushing the grid off the
                  // sheet rather than pretending the text is complete.
                  display: "-webkit-box",
                  WebkitLineClamp: 3,
                  WebkitBoxOrient: "vertical",
                  overflow: "hidden",
                }}
              >
                {entry.description}
              </p>
            )}
            {/* Ours, and attributed as ours — the convention the catalog schema
                sets out. On a clip round these lines are the ones that explain
                why an entrant honestly reported hearing nothing. */}
            {entry.curatorSummary && (
              <p
                style={{
                  fontFamily: "var(--deck-body)",
                  fontSize: 20,
                  fontWeight: 600,
                  lineHeight: 1.3,
                  color: COLORS.ink,
                  margin: "8px 0 0",
                }}
              >
                <span
                  style={{
                    fontSize: 15,
                    fontWeight: 700,
                    letterSpacing: "0.14em",
                    textTransform: "uppercase",
                    color: COLORS.inkFaint,
                  }}
                >
                  Our note{" "}
                </span>
                {entry.curatorSummary}
              </p>
            )}
          </div>
        ))}
      </div>
    );
  }

  function body() {
    switch (slide.type) {
      case "title":
        return titleSlide();

      case "lineup":
        return lineupSlide();

      case "speed":
        return (
          <Bars
            rows={[...stats]
              .sort((a, b) => (a.durationMs ?? Infinity) - (b.durationMs ?? Infinity))
              .map((s) => ({
                label: shortModel(s.model),
                value: s.durationMs,
                display: fmtDuration(s.durationMs),
              }))}
          />
        );

      case "spend":
        return (
          <Bars
            rows={[...stats]
              .sort((a, b) => (a.costUsd ?? 0) - (b.costUsd ?? 0))
              .map((s) => ({
                label: shortModel(s.model),
                value: s.costUsd,
                display: fmtCost(s.costUsd),
              }))}
          />
        );

      case "tokens":
        return (
          <TokenBars
            stats={[...stats].sort(
              (a, b) =>
                (a.inputTokens ?? 0) +
                (a.outputTokens ?? 0) -
                ((b.inputTokens ?? 0) + (b.outputTokens ?? 0))
            )}
          />
        );

      case "quote":
        return (
          <div>
            <span
              style={{
                fontFamily: "var(--deck-display)",
                fontWeight: 800,
                fontSize: 130,
                lineHeight: 0.6,
                color: COLORS.series1,
                opacity: 0.35,
                display: "block",
                height: 70,
              }}
            >
              &ldquo;
            </span>
            {/* Verbatim entrant text, machine-checked by verifyQuotes() before
                it ever reached this component. Large because it is falsifiable
                on screen, not because the judge chose it. */}
            <p
              style={{
                fontFamily: "var(--deck-body)",
                fontWeight: 500,
                fontSize: TYPE.evidence,
                lineHeight: 1.34,
                color: COLORS.ink,
                margin: 0,
                maxWidth: 1520,
              }}
            >
              {slide.quote}
            </p>
            <div style={{ marginTop: 34, display: "flex", alignItems: "baseline", gap: 22 }}>
              <span
                style={{
                  fontFamily: "var(--deck-display)",
                  fontWeight: 700,
                  fontSize: 34,
                  color: COLORS.ink,
                }}
              >
                — {nameFor(slide.entrant)}
              </span>
              <Label color={COLORS.inkFaint}>Verbatim · checked against the answer</Label>
            </div>
          </div>
        );

      case "faceplant":
        return (
          <div>
            <p
              style={{
                fontFamily: "var(--deck-display)",
                fontWeight: 800,
                fontSize: 52,
                color: COLORS.series2,
                margin: "0 0 26px",
              }}
            >
              {nameFor(slide.entrant)}
            </p>
            <p
              style={{
                fontFamily: "var(--deck-body)",
                fontSize: TYPE.claim,
                lineHeight: 1.36,
                color: COLORS.ink,
                margin: 0,
                maxWidth: 1520,
              }}
            >
              {prose(slide.what || "")}
            </p>
            {slide.quote && (
              <div style={{ marginTop: 32, display: "flex", gap: 24 }}>
                <div style={{ width: 6, background: COLORS.rule, borderRadius: 3, flexShrink: 0 }} />
                <p
                  style={{
                    fontFamily: "var(--deck-body)",
                    fontSize: TYPE.claimSmall,
                    lineHeight: 1.4,
                    color: COLORS.inkSoft,
                    margin: 0,
                    maxWidth: 1440,
                  }}
                >
                  &ldquo;{slide.quote}&rdquo;
                </p>
              </div>
            )}
          </div>
        );

      case "watchout":
        return (
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 38 }}>
            {(slide.points ?? []).map((p, n) => (
              <li key={n} style={{ display: "flex", gap: 30, alignItems: "flex-start" }}>
                <span
                  style={{
                    position: "relative",
                    width: 62,
                    height: 62,
                    flexShrink: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontFamily: "var(--deck-display)",
                    fontWeight: 800,
                    fontSize: 32,
                    color: COLORS.series1,
                  }}
                >
                  <InkCircleNum size={62} seed={`point-${n}`} color={COLORS.series1} />
                  {n + 1}
                </span>
                <span
                  style={{
                    fontFamily: "var(--deck-body)",
                    fontSize: TYPE.claim,
                    lineHeight: 1.34,
                    color: COLORS.ink,
                    paddingTop: 8,
                    maxWidth: 1480,
                  }}
                >
                  {prose(p)}
                </span>
              </li>
            ))}
          </ul>
        );

      case "podium": {
        if (rankingLocked) {
          return (
            <p
              style={{
                fontFamily: "var(--deck-body)",
                fontSize: TYPE.claim,
                lineHeight: 1.38,
                color: COLORS.inkSoft,
                margin: 0,
                maxWidth: 1400,
              }}
            >
              Sealed until every column has the host&rsquo;s score. The judge&rsquo;s ranking is a
              prediction, and reading it first would anchor the score it is supposed to be
              compared against.
            </p>
          );
        }
        // The one slide whose height is driven by the lineup rather than by the
        // design: a nine-model fan-out is a legitimate round, and at the sizes
        // that suit a three-model podium six entrants already overflow the sheet
        // and collide with the heading. So the scale steps down with the count
        // instead of the slide breaking.
        const tight = ordered.length > 4;
        const mark = tight ? 46 : 58;
        return (
          <ol
            style={{
              listStyle: "none",
              margin: 0,
              padding: 0,
              display: "grid",
              gap: tight ? 14 : 22,
            }}
          >
            {ordered.map((r, n) => (
              <li key={r.model} style={{ display: "flex", gap: tight ? 22 : 26, alignItems: "flex-start" }}>
                <span
                  style={{
                    position: "relative",
                    width: mark,
                    height: mark,
                    flexShrink: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontFamily: "var(--deck-display)",
                    fontWeight: 800,
                    fontSize: tight ? 25 : 30,
                    color: COLORS.ink,
                  }}
                >
                  <InkCircleNum size={mark} seed={`rank-${n}`} />
                  {n + 1}
                </span>
                <div style={{ minWidth: 0, paddingTop: tight ? 2 : 4 }}>
                  <div style={{ display: "flex", alignItems: "baseline", gap: 20 }}>
                    <span
                      style={{
                        fontFamily: "var(--deck-display)",
                        fontWeight: 700,
                        fontSize: tight ? 32 : 38,
                        color: COLORS.ink,
                      }}
                    >
                      {shortModel(r.model!)}
                    </span>
                    {/* The host's score is a dashboard fact sitting next to the
                        judge's placement — the disagreement is the segment. */}
                    {r.stat?.score != null && (
                      <Label color={COLORS.series1}>Host scored {r.stat.score}</Label>
                    )}
                  </div>
                  <p
                    style={{
                      fontFamily: "var(--deck-body)",
                      fontSize: tight ? 24 : TYPE.claimSmall,
                      lineHeight: 1.3,
                      color: COLORS.inkSoft,
                      margin: "4px 0 0",
                      maxWidth: 1380,
                    }}
                  >
                    {prose(r.rank.note)}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        );
      }

      case "verdict":
        // Only `sub` here: the shared header above already renders this slide's
        // heading, and the first version printed it a second time in the body,
        // so the closing slide read "Round Conclusion / Round Conclusion".
        //
        // The judge's closing read is the only content on this slide, so it is
        // necessarily its largest body element. The authority rule is held by
        // capping it below the deck's fact tier and stamping it in the header,
        // not by pretending it can be subordinate to nothing.
        return (
          <p
            style={{
              fontFamily: "var(--deck-body)",
              fontWeight: 600,
              fontSize: TYPE.claimLead,
              lineHeight: 1.28,
              color: COLORS.ink,
              margin: 0,
              maxWidth: 1560,
            }}
          >
            {prose(slide.sub || "")}
          </p>
        );

      default:
        return (
          <p
            style={{
              fontFamily: "var(--deck-body)",
              fontSize: TYPE.claim,
              lineHeight: 1.36,
              color: COLORS.ink,
              margin: 0,
              maxWidth: 1520,
            }}
          >
            {prose(slide.sub || slide.what || "")}
          </p>
        );
    }
  }

  const stamp = stampFor(slide.type, judgeName);
  const isTitle = slide.type === "title";
  const heading = slide.heading || FALLBACK_HEADING[slide.type];

  return (
    <div
      ref={rootRef}
      className="fixed inset-0 z-50 flex flex-col"
      // Fixed rather than a normal page flow so the app's nav bar does not sit
      // above the deck in a capture. This route is a presentation surface; the
      // site chrome has no business in the OBS frame.
      style={{ background: COLORS.ground }}
    >
      {/* ─── The sheet ─────────────────────────────────────────────────── */}
      {/* The padding lives on the outer element and the measured one has none,
          which is not fussiness: getBoundingClientRect() reports the border box,
          so measuring a padded element sizes the sheet to the padding as well
          and it overflows the window by exactly that much. */}
      <div className="min-h-0 flex-1 p-6">
        <div ref={boxRef} className="flex h-full w-full items-center justify-center">
        <div
          style={{
            width: STAGE_W * scale,
            height: STAGE_H * scale,
            position: "relative",
            opacity: scale > 0 ? 1 : 0,
          }}
        >
          {/* Two sheets peeking out behind the top one. Cheap physical depth,
              and it reads as "a thing that was made" rather than as a panel. */}
          <div
            style={{
              position: "absolute",
              inset: 0,
              transform: "rotate(-0.5deg) translate(-7px, 9px)",
              background: "#efe9dc",
              boxShadow: "0 18px 50px rgba(0,0,0,0.55)",
            }}
          />
          <div
            style={{
              position: "absolute",
              inset: 0,
              transform: "rotate(0.35deg) translate(6px, 5px)",
              background: "#f4efe4",
              boxShadow: "0 14px 40px rgba(0,0,0,0.45)",
            }}
          />

          <div
            style={{
              position: "absolute",
              inset: 0,
              overflow: "hidden",
              background: COLORS.paper,
              // The generated tile from scripts/make-paper-texture.mjs. It is
              // near-zero-mean by construction, so the surface the palette was
              // validated against survives it: #faf7f0 → #f7f4ec.
              backgroundImage: "url(/roundreview/paper.png)",
              backgroundRepeat: "repeat",
              backgroundSize: "256px 256px",
              boxShadow:
                "0 26px 70px rgba(0,0,0,0.6), 0 2px 0 rgba(255,255,255,0.5) inset",
            }}
          >
            <div
              style={{
                width: STAGE_W,
                height: STAGE_H,
                transform: `scale(${scale})`,
                transformOrigin: "top left",
              }}
            >
              <div
                style={{
                  width: STAGE_W,
                  height: STAGE_H,
                  padding: `${PAD_Y}px ${PAD_X}px 56px`,
                  display: "flex",
                  flexDirection: "column",
                  boxSizing: "border-box",
                }}
              >
                {/* Header: where you are, and whose words these are. The title
                    slide carries its own and skips this. */}
                {!isTitle && (
                  <>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "baseline",
                        justifyContent: "space-between",
                        gap: 40,
                        flexShrink: 0,
                      }}
                    >
                      <Label color={COLORS.inkFaint}>{challengeTitle}</Label>
                      {/* The stamp that makes §3.3 legible at a glance: a
                          viewer can tell a measured fact from a contestant's
                          opinion without reading a word of the slide. */}
                      <Label color={stamp.ours ? COLORS.series1 : COLORS.inkFaint}>
                        {stamp.text}
                      </Label>
                    </div>
                    <div style={{ margin: "16px 0 0", flexShrink: 0 }}>
                      <InkRule width={CONTENT_W} seed={`rule-${i}`} />
                    </div>
                  </>
                )}

                {/* A slide title is a chapter marker rather than a claim, so it
                    takes the display face even when the judge wrote it — and the
                    stamp directly above says whose read it is. The judge's
                    *prose* is what the authority rule caps, and that lives in
                    the body below in the body face. */}
                {!isTitle && heading && (
                  <h2
                    style={{
                      fontFamily: "var(--deck-display)",
                      fontWeight: 800,
                      fontSize: TYPE.factHeading,
                      lineHeight: 1.1,
                      color: COLORS.ink,
                      margin: "34px 0 0",
                      flexShrink: 0,
                    }}
                  >
                    {stamp.ours ? heading : prose(heading)}
                  </h2>
                )}

                {/* `overflow: hidden` is a guard, not a layout tool. A centred
                    flex child taller than its box grows in *both* directions,
                    so an over-long slide silently paints over the header rather
                    than simply running past the bottom edge. Clipping keeps a
                    bad slide merely cropped — recoverable on camera — instead
                    of scribbling on the elements that must stay legible. */}
                <div
                  style={{
                    flex: 1,
                    minHeight: 0,
                    overflow: "hidden",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "center",
                    paddingTop: isTitle ? 0 : 20,
                  }}
                >
                  {body()}
                </div>

                {/* The host's note lives on the title slide only — see the
                    comment in titleSlide(). It was on every slide until
                    2026-08-09; three repeated lines under every chart cost more
                    than the late-joiner case they bought. */}
              </div>
            </div>
          </div>
        </div>
        </div>
      </div>

      {/* ─── Chrome, on the black ───────────────────────────────────────── */}
      {/* Everything here is operator-facing and deliberately outside the sheet,
          so a crop framed on the paper catches none of it — including the
          aside, which is a line for the host to say, not for the audience to
          read.

          The left padding clears Next's dev-tools badge, which parks itself in
          the bottom-left corner and otherwise sits directly on top of the Arena
          link. That badge is dev-only, but this app is only ever run in dev on
          the host's machine, so "it disappears in production" is not a fix. */}
      <div
        className="flex shrink-0 items-center gap-8 pl-16 pr-7"
        style={{ height: 92, borderTop: "1px solid #232120" }}
      >
        <Link
          href={arenaHref}
          className="flex shrink-0 items-center gap-2 text-sm text-zinc-500 transition-colors hover:text-zinc-200"
          title="Back to the arena for this session"
        >
          <ArrowLeft className="h-4 w-4" /> Arena
        </Link>

        <p className="min-w-0 flex-1 truncate text-lg italic text-zinc-400" title={slide.aside || ""}>
          {slide.aside ? prose(slide.aside) : ""}
        </p>

        <span className="shrink-0 tabular-nums text-sm text-zinc-500">
          {i + 1} / {deck.length}
        </span>

        <button
          onClick={toggleFullscreen}
          title={fullscreen ? "Leave fullscreen (F)" : "Fullscreen (F)"}
          className="shrink-0 rounded-lg border border-zinc-800 p-2.5 text-zinc-400 hover:border-zinc-600 hover:text-zinc-100"
        >
          {fullscreen ? <Minimize2 className="h-5 w-5" /> : <Maximize2 className="h-5 w-5" />}
        </button>

        <div className="flex shrink-0 items-center gap-2">
          <button
            onClick={() => go(-1)}
            disabled={i === 0}
            title="Previous (←)"
            className="rounded-lg border border-zinc-800 p-2.5 text-zinc-300 hover:border-zinc-600 hover:text-white disabled:opacity-25"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
          <button
            onClick={() => go(1)}
            disabled={i === deck.length - 1}
            title="Next (→ or space)"
            className="rounded-lg border border-zinc-800 p-2.5 text-zinc-300 hover:border-zinc-600 hover:text-white disabled:opacity-25"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        </div>
      </div>
    </div>
  );
}
