// The Round Review deck's visual language.
//
// Design: 20260808_META_EVALUATION_AND_ROUND_SLIDESHOW.md §6.2, and the redesign
// punch list in 20260809_ROUND_REVIEW_DECK_REDESIGN_HANDOFF.md §3.1.
//
// Two things this file exists to make non-negotiable.
//
// **The stage is 1920×1080 and everything on it is in absolute pixels.** The
// host works in a ~1500px window (webcam and chat take the rest of the screen)
// but streams at 1080p, so a responsive deck would be laid out at one size and
// broadcast at another — you would be tuning line breaks you cannot see. The
// deck is instead authored at exactly stream resolution and CSS-scaled to fit
// whatever box it lands in, so the operator's window is a true preview. It also
// means charts can be drawn in known pixel coordinates, which is what makes the
// hand-drawn SVG below exact rather than approximate.
//
// **The type scale encodes the authority rule.** §3.3 of the handoff: nothing
// the judge says may ever be the most visually authoritative element on a
// screen, because the judge is a contestant and a judging error rendered as the
// headline is the channel's worst failure mode. So the tiers are assigned by
// *who is speaking*, not by taste:
//
//   FACT      — only for things the dashboard can prove: the challenge name,
//               measured values off the Run rows. The largest type in the deck.
//   EVIDENCE  — verbatim entrant text, machine-verified by verifyQuotes(). Large
//               because it is checkable, not because it is important.
//   CLAIM     — the judge's own prose. Capped below FACT, always stamped with
//               whose read it is.
//   CORRECTION— the host's operatorNote. Outranks the judge by colour and
//               framing rather than by size, which is how a correction should
//               read: authoritative without shouting.
//
// If a future change wants judge prose bigger than FACT, that is the rule being
// broken, not a font size being adjusted.

/** The authored stage. Never change these two without re-checking every slide. */
export const STAGE_W = 1920;
export const STAGE_H = 1080;

/** Side gutter. Generous — a stream crop that clips text is unrecoverable. */
export const PAD_X = 104;
export const PAD_Y = 72;

/** Usable content width inside the gutters. */
export const CONTENT_W = STAGE_W - PAD_X * 2;

export const COLORS = {
  /** The page behind the sheet. Near-black, warm rather than blue. */
  ground: "#0c0b0a",
  /** The sheet. This exact value is what the chart palette was validated on. */
  paper: "#faf7f0",
  /** Body ink — 15.8:1 on the textured surface. */
  ink: "#1c1a17",
  /** Secondary ink for labels and attribution. */
  inkSoft: "#5c554a",
  /** Faintest ink, for rules and stamps. */
  inkFaint: "#a39a88",
  /** Drawn rules. */
  rule: "#c4baa6",
  /** dataviz categorical slot 1 — 4.01:1 on the textured surface. */
  series1: "#2a78d6",
  /**
   * dataviz categorical slot 2 — 2.90:1 on the textured surface, under the 3:1
   * bar. That is *why* every bar carries a direct value label; the split must
   * never rest on colour alone. See the header of make-paper-texture.mjs for
   * where these numbers come from.
   */
  series2: "#eb6834",
  /** The host's red pen. Reserved for operatorNote — nothing else may use it. */
  correction: "#a8322a",
  correctionWash: "#fdf0e9",
} as const;

/**
 * Type sizes, in stage pixels. Named by speaker (see the header), not by size,
 * so that using the wrong one is visibly a category error at the call site.
 */
export const TYPE = {
  /** Challenge name on the title slide. The deck's largest type. */
  factHero: 104,
  /** Slide headings. */
  factHeading: 60,
  /** Measured values on charts, rank numbers. */
  factValue: 42,
  /** Verbatim, verified entrant text. */
  evidence: 50,
  /** Judge prose at its largest — deliberately below factHero. */
  claimLead: 46,
  /** Judge prose, normal. */
  claim: 36,
  /** Secondary prose. */
  claimSmall: 29,
  /** Stamps, legends, small caps. */
  label: 22,
} as const;

/** Bar-chart geometry. Fixed pixels, which is what lets the SVG be exact. */
export const CHART = {
  labelW: 400,
  gap: 28,
  get trackW() {
    return CONTENT_W - this.labelW - this.gap;
  },
} as const;

/**
 * Row geometry for a chart of `rows` bars, and the matching type sizes.
 *
 * The sheet is a fixed 1080px tall and a chart gets roughly 760 of them. At the
 * original single size (58px rows, 18px gaps) that runs out at ten entrants —
 * and the overflow does not look like an overflow, because the slide body is a
 * centred flex child clipped top and bottom, so an eleventh model simply removes
 * the first and last bars from the screen.
 *
 * Cross-round reviews made that reachable (§12): a round of five plus seven
 * earlier answers is twelve bars. So the scale steps down with the count instead
 * of the chart silently losing rows. Twelve at the tightest step is 590px of
 * bars, which still reads across a room; that is also why MAX_REVIEW_ENTRANTS is
 * twelve rather than a rounder, larger number.
 */
export function chartGeom(rows: number): {
  rowH: number;
  rowGap: number;
  barH: number;
  labelSize: number;
  valueSize: number;
} {
  if (rows <= 6) return { rowH: 58, rowGap: 18, barH: 40, labelSize: 30, valueSize: TYPE.factValue };
  if (rows <= 9) return { rowH: 50, rowGap: 14, barH: 34, labelSize: 26, valueSize: 34 };
  return { rowH: 40, rowGap: 10, barH: 26, labelSize: 22, valueSize: 28 };
}

/** Short display name for a model id — the vendor prefix is noise on a slide. */
export function shortModel(id: string): string {
  const slash = id.indexOf("/");
  return slash === -1 ? id : id.slice(slash + 1);
}

/**
 * One entrant as introduced on the line-up slide.
 *
 * This slide exists because the audience does not know what "seed-2.0-lite" or
 * "muse-spark-1.1" is, or who makes them. Every other slide labels entrants by
 * their short name, which is only meaningful once somebody has said that one is
 * ByteDance's and one is Meta's.
 *
 * `description` is OpenRouter's own blurb and is usually **truncated
 * mid-sentence** — its feed caps at ~200 chars for most models and the
 * /endpoints route returns the same short text, so there is no fuller copy to
 * fetch. `curatorSummary` is ours, written to be read out loud, and renders
 * beneath the official text attributed as ours rather than replacing it. That
 * split is the convention the OpenRouterModel schema already sets out; the
 * deck follows it rather than inventing a second one.
 */
export type LineupEntry = {
  model: string;
  /** "Google", "ByteDance Seed" — who made it. The point of the slide. */
  company: string;
  description: string;
  curatorSummary: string | null;
  /** ISO timestamp of the run this entrant's answer came from. */
  ranAt: string | null;
  /**
   * Answered in an earlier fan-out rather than the round just run (§12).
   *
   * Shown on the card, not hidden: a deck that ranks an answer from March
   * against one from today has to say so, or the speed and cost bars quietly
   * become a comparison between two different weeks' routing and pricing.
   */
  fromEarlierRound: boolean;
};

/**
 * The company behind a model id.
 *
 * Prefers OpenRouter's own `name` ("Google: Gemini 3.6 Flash"), which carries
 * the vendor as a prefix and is how that vendor chooses to be styled — "Z.ai",
 * "ByteDance Seed". Falls back to prettifying the id's vendor segment for
 * manual rows and script/… providers that never appear in the catalog.
 */
export function companyOf(id: string, catalogName?: string | null): string {
  const colon = catalogName?.indexOf(":") ?? -1;
  if (catalogName && colon > 0) return catalogName.slice(0, colon).trim();

  const slash = id.indexOf("/");
  if (slash === -1) return "";
  const raw = id.slice(0, slash).replace(/^~/, "");
  const pretty: Record<string, string> = {
    openai: "OpenAI",
    anthropic: "Anthropic",
    google: "Google",
    meta: "Meta",
    "z-ai": "Z.ai",
    "bytedance-seed": "ByteDance Seed",
    "x-ai": "xAI",
    qwen: "Qwen",
    xiaomi: "Xiaomi",
  };
  return pretty[raw] ?? raw.charAt(0).toUpperCase() + raw.slice(1);
}
