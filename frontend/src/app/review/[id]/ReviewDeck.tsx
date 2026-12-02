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
import {
  promoteLateJoiners,
  unblindProse,
  type DeckStat,
  type ReviewDefect,
  type ReviewRankEntry,
  type ReviewSlide,
} from "@/lib/roundReview";
import {
  CHART,
  COLORS,
  CONTENT_W,
  PAD_X,
  PAD_Y,
  STAGE_H,
  STAGE_W,
  TYPE,
  chartGeom,
  shortModel,
  type LineupEntry,
} from "./deckTheme";
import { InkBar, InkBox, InkCircleNum, InkRule, InkUnderline, InkVRule } from "./ink";

// The Round Review deck. Design: docs/design/20260808_META_EVALUATION_AND_ROUND_SLIDESHOW.md
// §6.2, redesigned per docs/design/20260809_ROUND_REVIEW_DECK_REDESIGN_HANDOFF.md §3.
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

/**
 * Shrink a slide's body until it fits the sheet, rather than clipping it.
 *
 * The stage is a fixed 1920×1080 and the body box is roughly 780 of those
 * pixels tall. Every slide layout is sized to fit that, and the ones whose
 * height is driven by the entrant count (the charts, the line-up, the podium)
 * step down as the count grows — but "sized to fit" is a claim about the cases
 * anyone thought of, and the failure mode when it is wrong is genuinely bad: the
 * body is a *centred* flex child under `overflow: hidden`, so content that is
 * too tall is cropped at **both** ends. An overlong podium does not run off the
 * bottom where the host would see it, it silently removes first place.
 *
 * So the last line of defence is measured rather than reasoned: if the content
 * is taller than the box, scale it down by exactly the ratio. Nothing is lost
 * and nothing has to be predicted. The floor exists because past about 60% the
 * slide is unreadable on a stream anyway, and at that point cropping is the
 * more honest failure — it looks broken, which it is.
 *
 * This measures layout height (`offsetHeight`), which its own transform does not
 * affect, so there is no observer feedback loop.
 */
function AutoFit({ children }: { children: React.ReactNode }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useIsoLayoutEffect(() => {
    const box = boxRef.current;
    const inner = innerRef.current;
    if (!box || !inner) return;
    const fit = () => {
      const avail = box.clientHeight;
      const need = inner.offsetHeight;
      setScale(avail > 0 && need > avail ? Math.max(avail / need, 0.6) : 1);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(inner);
    ro.observe(box);
    return () => ro.disconnect();
  }, []);

  return (
    <div
      ref={boxRef}
      style={{
        flex: 1,
        minHeight: 0,
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
      }}
    >
      <div ref={innerRef} style={{ transform: `scale(${scale})`, transformOrigin: "center center" }}>
        {children}
      </div>
    </div>
  );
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

/**
 * "12 Mar 2026" — when an entrant from an earlier round actually ran.
 *
 * Day precision, and always with the year: a deck is read back in an edit weeks
 * later, and "March" without a year is the kind of caption that quietly becomes
 * wrong. Explicitly en-GB rather than the viewer's locale, because the stage is
 * authored at fixed pixel widths and a date that grows by four glyphs on one
 * machine reflows a label that was measured on another.
 */
function roundDate(iso: string | null): string {
  if (!iso) return "earlier round";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "earlier round";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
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
 *
 * Both shrink as the value type shrinks (chartGeom), because a gutter cut for
 * 42px numerals wastes a slice of the track once the numerals are 28px — and a
 * twelve-bar chart has no slice to spare. Deliberately **not** proportional
 * though: a label's width is glyphs plus a fixed 20px offset from the bar, so
 * scaling the whole thing by the type ratio undershoots. It did, by about ten
 * pixels, and the twelve-row token chart lost the "k" off its longest label.
 * The blend below keeps just over half the gutter fixed, which covers the
 * offset and leaves margin for a longer number than any measured so far.
 */
const GUTTER_SINGLE = 230;
const GUTTER_SPLIT = 340;

function gutterFor(base: number, valueSize: number): number {
  return Math.round(base * (0.55 + 0.45 * (valueSize / TYPE.factValue)));
}

type BarRow = {
  label: string;
  value: number | null;
  display: string;
  /** Overrides the series colour for this row alone. See the spend chart. */
  color?: string;
};

function Bars({
  rows,
  color = COLORS.series1,
  gutter = GUTTER_SINGLE,
}: {
  rows: BarRow[];
  color?: string;
  gutter?: number;
}) {
  const geom = chartGeom(rows.length);
  const trackW = CHART.trackW - gutterFor(gutter, geom.valueSize);
  const max = Math.max(...rows.map((r) => r.value ?? 0), 0) || 1;
  const chartH = rows.length * geom.rowH + (rows.length - 1) * geom.rowGap;

  return (
    <div style={{ display: "flex", gap: CHART.gap }}>
      <div style={{ width: CHART.labelW, flexShrink: 0 }}>
        {rows.map((row, i) => (
          <div
            key={row.label}
            style={{
              height: geom.rowH,
              marginBottom: i === rows.length - 1 ? 0 : geom.rowGap,
              display: "flex",
              alignItems: "center",
              justifyContent: "flex-end",
              fontFamily: "var(--deck-display)",
              fontWeight: 600,
              fontSize: geom.labelSize,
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
          const top = i * (geom.rowH + geom.rowGap);
          return (
            <div key={row.label} style={{ position: "absolute", top, height: geom.rowH, width: "100%" }}>
              <div style={{ position: "absolute", top: (geom.rowH - geom.barH) / 2 - 3, left: 0 }}>
                <InkBar
                  width={w}
                  height={geom.barH}
                  color={row.color ?? color}
                  seed={`bar-${row.label}-${row.display}`}
                />
              </div>
              <span
                style={{
                  position: "absolute",
                  left: w + 20,
                  top: 0,
                  height: geom.rowH,
                  display: "flex",
                  alignItems: "center",
                  fontFamily: "var(--deck-display)",
                  fontWeight: 800,
                  fontSize: geom.valueSize,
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
  const geom = chartGeom(stats.length);
  const trackW = CHART.trackW - gutterFor(GUTTER_SPLIT, geom.valueSize);
  const total = (s: DeckStat) => (s.inputTokens ?? 0) + (s.outputTokens ?? 0);
  const max = Math.max(...stats.map(total), 0) || 1;
  const chartH = stats.length * geom.rowH + (stats.length - 1) * geom.rowGap;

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
                height: geom.rowH,
                marginBottom: i === stats.length - 1 ? 0 : geom.rowGap,
                display: "flex",
                alignItems: "center",
                justifyContent: "flex-end",
                fontFamily: "var(--deck-display)",
                fontWeight: 600,
                fontSize: geom.labelSize,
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
            const top = i * (geom.rowH + geom.rowGap);
            return (
              <div key={s.model} style={{ position: "absolute", top, height: geom.rowH, width: "100%" }}>
                <div
                  style={{
                    position: "absolute",
                    top: (geom.rowH - geom.barH) / 2 - 3,
                    left: 0,
                    display: "flex",
                  }}
                >
                  {/* The input segment gets no end cap: it butts against the
                      output segment, and a drawn cap there would read as a gap
                      rather than as a join. */}
                  <InkBar
                    width={inW}
                    height={geom.barH}
                    color={COLORS.series1}
                    seed={`tin-${s.model}`}
                    capEnd={false}
                  />
                  <div style={{ marginLeft: -10 }}>
                    <InkBar
                      width={outW}
                      height={geom.barH}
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
                    height: geom.rowH,
                    display: "flex",
                    alignItems: "center",
                    fontFamily: "var(--deck-display)",
                    fontWeight: 800,
                    fontSize: geom.valueSize,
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
  /**
   * Which slice of the defect list this sheet shows (0-based). Only on
   * `defects` slides, and set by buildDeck rather than by the judge — how many
   * rows fit on a sheet is a layout fact the judge has no way to know.
   */
  defectPage?: number;
};

/**
 * Defect rows per sheet.
 *
 * Five, so every sheet uses the large type below (the "tight" sizes only kick
 * in above five rows) and reads on a recorded video; it was eight until
 * 2026-10-27. The body is a centred flex child cropped at both ends, so too
 * many rows do not overflow politely off the bottom — they push the *most
 * serious* defect off the top of the screen. The list pages instead of
 * truncating, so this number decides sheet count and never decides what the
 * audience is allowed to see.
 */
const DEFECTS_PER_SLIDE = 5;

const DEFECTS_HEADING = "What went wrong, and in whose answer";

/**
 * Normalise the judge's slides into what actually gets shown.
 *
 * The stat slides are *ours*, not the judge's: it may omit them, order them
 * oddly or emit two, but they are the backbone of the segment and the numbers
 * are ours regardless. So speed/spend/tokens exist exactly once, in that order,
 * right after the title. Everything else keeps the judge's ordering, which is
 * the part it is actually qualified to decide.
 */
function buildDeck(judgeSlides: ReviewSlide[], defectCount: number): DeckSlide[] {
  const narrative = judgeSlides.filter(
    (s) => s.type !== "speed" && s.type !== "spend"
  );
  const title = narrative.find((s) => s.type === "title");
  let rest: DeckSlide[] = narrative.filter((s) => s !== title);

  // The defect list is data, so its slides are ours to guarantee the same way
  // the stat slides are. A judge that fills the list and forgets the slide would
  // otherwise strand the round's whole error tally in the database — which is
  // the failure this feature exists to fix, reappearing one level up.
  //
  // How MANY sheets is ours too. The judge is asked for exactly one `defects`
  // slide however long its list is, because the tally is now uncapped and the
  // row budget is a layout fact it cannot see. A twenty-two-defect round pages
  // across three sheets here rather than showing eight and quietly dropping
  // fourteen, which is what the old single slide did.
  if (defectCount > 0) {
    const pages = Math.ceil(defectCount / DEFECTS_PER_SLIDE);
    // Keep whatever the judge sent — its heading and aside are written for this
    // round — and keep its position in the running order. If it sent none, the
    // run goes before the podium, so the audience sees what went wrong before
    // they see who won. If it sent several, the first one wins.
    const sentAt = rest.findIndex((s) => s.type === "defects");
    const sent = sentAt === -1 ? null : rest[sentAt];
    const others = rest.filter((s) => s.type !== "defects");
    let at: number;
    if (sentAt === -1) {
      const podium = others.findIndex((s) => s.type === "podium");
      at = podium === -1 ? others.length : podium;
    } else {
      // Slides before the judge's own defects slide keep their indices when the
      // defects slides are filtered out, so this is where the run reinserts.
      at = rest.slice(0, sentAt).filter((s) => s.type !== "defects").length;
    }
    const sheets: DeckSlide[] = Array.from({ length: pages }, (_, page) => ({
      type: "defects" as const,
      // The aside is read aloud to introduce the point; on a continuation sheet
      // the point has already been introduced, so repeating it would have the
      // presenter say the same sentence three times.
      aside: page === 0 ? (sent?.aside ?? "") : "",
      heading: sent?.heading || DEFECTS_HEADING,
      defectPage: page,
    }));
    rest = [...others.slice(0, at), ...sheets, ...others.slice(at)];
  } else {
    // No defects found is a real result, but an empty slide is not a way to say
    // it — `howItWent` carries that sentence instead.
    rest = rest.filter((s) => s.type !== "defects");
  }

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
  defects: "What went wrong, and in whose answer",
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
  defects,
  blindMap,
  hookLine,
  challengeTitle,
  judgeModel,
  evidenceMode,
  inputNoun,
  operatorNote,
  hostScoresPending,
  unscoredCount,
  historyCount,
  arenaHref,
}: {
  slides: ReviewSlide[];
  stats: DeckStat[];
  lineup: LineupEntry[];
  ranking: ReviewRankEntry[];
  /** The round's error tally, most serious first. Rendered against model names. */
  defects: ReviewDefect[];
  blindMap: Record<string, string>;
  hookLine: string | null;
  challengeTitle: string;
  judgeModel: string;
  evidenceMode: string;
  inputNoun: string;
  operatorNote: string | null;
  /**
   * At least one answer has no host score yet.
   *
   * This used to seal the podium outright. It now only captions it: the judge's
   * ranking always shows, and this says it is standing alone. See the podium
   * case for why the anchoring argument does not survive publication.
   */
  hostScoresPending: boolean;
  /**
   * How many columns still need a score. The caption says the number.
   *
   * A bare "unscored" was the deck's most confusing screen: it reads as a broken
   * slide rather than an incomplete one, and gives the host no way to tell
   * whether finishing is one score away or five.
   */
  unscoredCount: number;
  /** Entrants pulled in from earlier fan-outs of this challenge (§12). */
  historyCount: number;
  arenaHref: string;
}) {
  // Only defects that resolve to a real model reach the slide. Its entire job is
  // to say in whose answer, so a row reading "Entrant Z" — which is what a judge
  // labelling a defect with a letter this round never had would produce — is an
  // unattributable accusation on a published page. The dropped ones stay in the
  // stored review and in `quoteChecks`, where a judge inventing entrants is a
  // finding about the judge rather than a slide about a model. Same rule the
  // podium has always applied to the ranking.
  //
  // Counted before the deck is built, so a list that resolves to nothing takes
  // its slide with it rather than leaving an empty sheet in the running order.
  //
  // Then the newcomers go to the top. When a round is reopened because models
  // launched after it was recorded, what those models did is the reason the
  // segment exists — and the judge cannot order for that, because it is never
  // told which entrants are new (the route withholds it deliberately, so that
  // "this one arrived later" cannot be read as "this one is better"). So the
  // judge orders by severity, as it should, and the deck promotes the late
  // joiners afterwards. Both partitions keep the judge's severity ordering
  // intact: filter is stable, and nothing is dropped or re-ranked.
  const lateJoiners = useMemo(
    () => new Set(stats.filter((s) => s.joinedLate).map((s) => s.model)),
    [stats]
  );
  const namedDefects = useMemo(
    () =>
      promoteLateJoiners(
        defects.filter((d) => blindMap[d.entrant]),
        blindMap,
        lateJoiners
      ),
    [defects, blindMap, lateJoiners]
  );
  const deck = useMemo(
    () => buildDeck(judgeSlides, namedDefects.length),
    [judgeSlides, namedDefects.length]
  );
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
            {/* A cross-round review is a different claim from a round review and
                has to be labelled as one on the first slide. The entrants
                answered the identical prompt on the identical input — that is
                enforced, not assumed (§12) — but they did not answer it on the
                same day, and speed and cost in particular are properties of the
                week a model was routed in. */}
            {historyCount > 0 && (
              <>
                {" "}
                Includes {historyCount} answer{historyCount === 1 ? "" : "s"} from earlier
                rounds of this same challenge — same prompt, same input, different day.
              </>
            )}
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
    // Two columns up to six entrants, three to nine, four beyond — a nine-model
    // fan-out is a legitimate round, a cross-round review reaches twelve, and
    // neither may spill off the sheet. The blurbs shorten as the columns narrow:
    // three lines of 20px type in a quarter-width column is six lines of orphans.
    const columns = lineup.length > 9 ? 4 : lineup.length > 6 ? 3 : 2;
    const dense = columns === 4;
    const blurbLines = dense ? 2 : 3;
    return (
      <div
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(${columns}, 1fr)`,
          columnGap: dense ? 34 : 48,
          rowGap: dense ? 18 : 26,
        }}
      >
        {lineup.map((entry) => (
          <div key={entry.model}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
              <Label color={COLORS.series1}>{entry.company || "Unlisted"}</Label>
              {/* An entrant from an earlier fan-out is introduced as one. The
                  audience is about to see its bar next to answers produced
                  minutes ago, and a chart that silently mixes two sittings is
                  the sort of thing this dashboard exists not to do. */}
              {entry.fromEarlierRound && (
                <Label color={COLORS.inkFaint}>{roundDate(entry.ranAt)}</Label>
              )}
            </div>
            <div
              style={{
                fontFamily: "var(--deck-display)",
                fontWeight: 700,
                fontSize: dense ? 26 : 30,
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
                fontSize: dense ? 16 : 18,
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
                  fontSize: dense ? 18 : 20,
                  lineHeight: 1.34,
                  color: COLORS.inkSoft,
                  margin: "10px 0 0",
                  // OpenRouter's blurb is usually already cut off mid-sentence;
                  // clamping keeps a long one from pushing the grid off the
                  // sheet rather than pretending the text is complete.
                  display: "-webkit-box",
                  WebkitLineClamp: blurbLines,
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
                  fontSize: dense ? 18 : 20,
                  fontWeight: 600,
                  lineHeight: 1.3,
                  color: COLORS.ink,
                  margin: "8px 0 0",
                  // Clamped in every tier, not just the dense one. This is our
                  // own copy and has no length limit anywhere — a curator note
                  // written as a paragraph pushes the whole grid off the bottom
                  // of the sheet, and unlike the blurb above there was nothing
                  // stopping it.
                  display: "-webkit-box",
                  WebkitLineClamp: dense ? 3 : 4,
                  WebkitBoxOrient: "vertical",
                  overflow: "hidden",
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
        // A batched column has no duration and never will: OpenRouter reports no
        // latency for a batched generation, so there is nothing to plot. It used
        // to plot as 0.0s, which put the slowest purchase at the top of a chart
        // about speed. Same treatment as an unpaid column on the spend slide —
        // sorted out of the ranking, and labelled in TEXT rather than by colour
        // alone, because this deck's palette does not carry meaning on its own.
        return (
          <Bars
            rows={[...stats]
              .sort((a, b) => (a.durationMs ?? Infinity) - (b.durationMs ?? Infinity))
              .map((s) => ({
                label: shortModel(s.model),
                value: s.durationMs,
                display:
                  s.durationMs == null && s.viaBatch ? "batch — not timed" : fmtDuration(s.durationMs),
                color: s.durationMs == null && s.viaBatch ? COLORS.series2 : undefined,
              }))}
          />
        );

      case "spend": {
        const batched = stats.filter((s) => s.viaBatch && !s.pending).length;
        const waiting = stats.filter((s) => s.pending).length;
        return (
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <Bars
            rows={[...stats]
              // A column still queued on the batch endpoint has no cost yet.
              // Sorting it as 0 puts "unknown" at the cheap end of a chart
              // about price, which is the one place it must not sit.
              .sort((a, b) =>
                a.pending !== b.pending
                  ? Number(a.pending) - Number(b.pending)
                  : (a.costUsd ?? 0) - (b.costUsd ?? 0)
              )
              .map((s) => ({
                label: shortModel(s.model),
                value: s.pending ? null : s.costUsd,
                // The marker is in the TEXT, not only in the colour. This deck's
                // palette is documented as failing the 3:1 contrast bar on
                // series2, which is exactly why every bar already carries a
                // direct label — a viewer who cannot separate the two hues
                // still reads "batch" here.
                display: s.pending
                  ? "not in yet"
                  : s.viaBatch
                    ? `${fmtCost(s.costUsd)} batch`
                    : fmtCost(s.costUsd),
                color: s.viaBatch ? COLORS.series2 : undefined,
              }))}
          />
          {(batched > 0 || waiting > 0) && (
            <div
              style={{
                fontFamily: "var(--deck-display)",
                fontSize: TYPE.label,
                color: COLORS.inkSoft,
                paddingLeft: CHART.labelW + CHART.gap,
                lineHeight: 1.45,
              }}
            >
              {batched > 0 && (
                <div>
                  <span style={{ color: COLORS.series2, fontWeight: 800 }}>batch</span> — bought on
                  the 24-hour endpoint at about half price. Same model, different purchase.
                </div>
              )}
              {waiting > 0 && <div>&ldquo;not in yet&rdquo; — still queued; its cost is unknown, not zero.</div>}
            </div>
          )}
          </div>
        );
      }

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
        // verifyQuotes() blanks a quote it could not find in the answer it was
        // attributed to. That is the right call — a fabricated quote must never
        // reach the screen — but the slide then rendered a giant opening quote
        // mark over nothing, which looks like a rendering bug rather than the
        // finding it actually is. Name it.
        if (!slide.quote) {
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
              The quote {judgeName} put on this slide could not be found in{" "}
              {nameFor(slide.entrant)}&rsquo;s answer, so it was dropped. Nothing here is
              verbatim, which is itself worth saying out loud.
            </p>
          );
        }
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
        // Same rule as the podium: a slide with nothing in it says so. The judge
        // is asked for two or three points and occasionally sends a heading with
        // an empty array, which rendered as a titled sheet of blank paper.
        if (!(slide.points ?? []).length) {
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
              {judgeName} raised nothing specific to look at on this slide.
            </p>
          );
        }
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

      case "defects": {
        // buildDeck only emits this slide when there is a list to put on it, so
        // an empty one means the judge sent the type with no data behind it.
        if (namedDefects.length === 0) {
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
              {judgeName} did not return a defect list for this round.
            </p>
          );
        }
        // Height is driven by the row count, exactly as on the podium, and the
        // same clipping trap applies: the body is a centred flex child cropped
        // at both ends, so an overlong list removes the *most serious* defect
        // from the top of the screen rather than dropping the least serious off
        // the bottom. So the sheet still shows at most DEFECTS_PER_SLIDE rows —
        // but the rest now follow on the next sheet instead of being thrown
        // away with a footnote. buildDeck sized the run; this just reads its
        // slice off the same list.
        const page = slide.defectPage ?? 0;
        const start = page * DEFECTS_PER_SLIDE;
        const shown = namedDefects.slice(start, start + DEFECTS_PER_SLIDE);
        const pages = Math.ceil(namedDefects.length / DEFECTS_PER_SLIDE);
        const tight = shown.length > 5;
        const mark = tight ? 44 : 54;
        return (
          <div>
            <ol
              style={{
                listStyle: "none",
                margin: 0,
                padding: 0,
                display: "grid",
                gap: tight ? 16 : 24,
              }}
            >
              {shown.map((d, n) => (
                <li
                  key={n}
                  style={{ display: "flex", gap: tight ? 20 : 26, alignItems: "flex-start" }}
                >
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
                      fontSize: tight ? 24 : 29,
                      color: COLORS.series2,
                    }}
                  >
                    {/* Numbering runs across the whole tally, not per sheet:
                        "9" on the second sheet is how a viewer knows this is
                        one list continuing rather than a new one starting. */}
                    <InkCircleNum
                      size={mark}
                      seed={`defect-${start + n}`}
                      color={COLORS.series2}
                    />
                    {start + n + 1}
                  </span>
                  <div style={{ minWidth: 0, paddingTop: tight ? 2 : 4 }}>
                    {/* The model name leads the row and is the whole point of
                        this slide: the deck already had somewhere to say what
                        went wrong and nowhere to say in whose answer. */}
                    <span
                      style={{
                        fontFamily: "var(--deck-display)",
                        fontWeight: 700,
                        fontSize: tight ? 29 : 34,
                        color: COLORS.series2,
                      }}
                    >
                      {nameFor(d.entrant)}
                    </span>
                    <p
                      style={{
                        fontFamily: "var(--deck-body)",
                        fontSize: tight ? 24 : TYPE.claimSmall,
                        lineHeight: 1.3,
                        color: COLORS.ink,
                        margin: "2px 0 0",
                        maxWidth: 1420,
                        display: "-webkit-box",
                        WebkitLineClamp: tight ? 2 : 3,
                        WebkitBoxOrient: "vertical",
                        overflow: "hidden",
                      }}
                    >
                      {prose(d.what)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
            {/* Nothing is hidden any more, so this says where you are in the
                tally rather than what was dropped. Only when it pages: on a
                one-sheet round it would be a counter reading "1 of 1". */}
            {pages > 1 && (
              <p
                style={{
                  fontFamily: "var(--deck-body)",
                  fontSize: 22,
                  color: COLORS.inkFaint,
                  margin: "22px 0 0",
                }}
              >
                {start + 1}&ndash;{start + shown.length} of {namedDefects.length} defects
                {page + 1 < pages ? " — continues" : ""}
              </p>
            )}
          </div>
        );
      }

      case "podium": {
        // A ranking that resolved to nothing. Reachable when the judge labels an
        // entrant with something the blind map has no key for, and it used to
        // render as an empty <ol> — a heading over blank paper, on camera, with
        // no way to tell a gated slide from a broken one. Say what happened.
        if (ordered.length === 0) {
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
              {ranking.length === 0
                ? `${judgeName} did not return a ranking for this round.`
                : `${judgeName} returned a ranking, but none of its entrant labels match this round. Nothing here can be attributed to a model, so nothing is shown.`}
            </p>
          );
        }
        // The one slide whose height is driven by the lineup rather than by the
        // design, and the one that has actually run out of sheet.
        //
        // The body box is about 780 stage pixels. A ranking row is roughly 120
        // of them at the original scale and 100 at the smaller one, so a
        // single-column podium runs out at seven — and the failure is invisible
        // rather than obvious, because the body is a *centred* flex child that
        // is clipped top and bottom: the eighth entrant does not appear below
        // the fold, it removes first place from the screen.
        //
        // Two columns past six, rather than yet another type-size step. Six rows
        // at the readable size is ~690px and fits; twelve at a size small enough
        // to stack is unreadable across a room, which is the whole job. The
        // numerals carry the reading order, so left-then-right needs no
        // explaining. Notes are clamped rather than trusted — a judge that
        // writes three sentences where it was asked for one line is the actual
        // overflow risk, and clamping is the only guard that holds against it.
        // One row earlier when the unscored caption is showing. That caption is
        // ~50 stage pixels and six rows already run to ~690 of the ~780 the
        // sheet has, so the two together overflow — and this is the slide whose
        // overflow silently removes *first place* from the top of the screen
        // rather than dropping last place off the bottom.
        const split = ordered.length > (hostScoresPending ? 5 : 6);
        const tight = ordered.length > 4;
        const mark = tight ? 46 : 58;
        const perColumn = split ? Math.ceil(ordered.length / 2) : ordered.length;
        // Two independent lists rather than one two-column grid. A grid shares
        // its row track heights across both columns, so one entry whose note
        // wraps to three lines opens a matching hole beside the short entry
        // opposite it — which on paper reads as a mistake rather than as a
        // layout. Splitting the array costs one line and the columns then set
        // their own rhythm.
        const columns = split
          ? [ordered.slice(0, perColumn), ordered.slice(perColumn)]
          : [ordered];
        return (
          <div>
            {/* The ranking used to be sealed until the host had scored every
                column, on the reasoning that reading a prediction first anchors
                the judgement it is meant to be compared against. That reasoning
                holds for the host, in the arena, before scoring — and it was
                the wrong gate to put here: this deck is also the published
                artefact, so an unscored round published a slide that read as
                broken to everyone who was never going to score it anyway.
                The prediction shows; the caption keeps it honest about what it
                is, and the per-row score labels ("Auto-graded" from the grade-round
                skill, "Host scored" by hand) appear as they arrive. */}
            {hostScoresPending && (
              <p
                style={{
                  fontFamily: "var(--deck-body)",
                  fontSize: 24,
                  lineHeight: 1.3,
                  color: COLORS.inkFaint,
                  margin: "0 0 20px",
                  maxWidth: 1440,
                }}
              >
                {judgeName}&rsquo;s own ranking, with no score to compare it against
                {unscoredCount > 0
                  ? ` — ${unscoredCount} of ${unscoredCount === ordered.length ? "these" : "these answers"} ${unscoredCount === 1 ? "is" : "are"} unscored.`
                  : "."}
              </p>
            )}
          <div style={{ display: "flex", gap: 48, alignItems: "flex-start" }}>
            {columns.map((column, c) => (
          <ol
            key={c}
            style={{
              listStyle: "none",
              margin: 0,
              padding: 0,
              flex: 1,
              minWidth: 0,
              display: "grid",
              gap: tight ? 14 : 22,
              alignContent: "start",
            }}
          >
            {column.map((r, j) => {
              const n = c * perColumn + j;
              return (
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
                  <div style={{ display: "flex", alignItems: "baseline", gap: 20, flexWrap: "wrap" }}>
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
                      <Label color={COLORS.series1}>
                        {r.stat.scoredBy === "auto" ? "Auto-graded" : "Host scored"} {r.stat.score}
                      </Label>
                    )}
                    {/* An entrant from an earlier fan-out is placed against
                        today's answers, so the deck says which week it came
                        from rather than letting the podium imply one sitting. */}
                    {r.stat?.fromEarlierRound && (
                      <Label color={COLORS.inkFaint}>{roundDate(r.stat.ranAt)}</Label>
                    )}
                  </div>
                  <p
                    style={{
                      fontFamily: "var(--deck-body)",
                      fontSize: tight ? 24 : TYPE.claimSmall,
                      lineHeight: 1.3,
                      color: COLORS.inkSoft,
                      margin: "4px 0 0",
                      maxWidth: split ? 700 : 1380,
                      display: "-webkit-box",
                      WebkitLineClamp: split ? 3 : 2,
                      WebkitBoxOrient: "vertical",
                      overflow: "hidden",
                    }}
                  >
                    {prose(r.rank.note)}
                  </p>
                </div>
              </li>
              );
            })}
          </ol>
            ))}
          </div>
          </div>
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
                    of scribbling on the elements that must stay legible.
                    AutoFit sits in front of that guard and shrinks the body to
                    fit first, so the clip is reached only in the extreme; keyed
                    by slide so each one measures itself fresh. */}
                <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, paddingTop: isTitle ? 0 : 20 }}>
                  <AutoFit key={i}>{body()}</AutoFit>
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
