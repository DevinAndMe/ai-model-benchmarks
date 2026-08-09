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
  rowH: 58,
  rowGap: 18,
  get trackW() {
    return CONTENT_W - this.labelW - this.gap;
  },
} as const;

/** Short display name for a model id — the vendor prefix is noise on a slide. */
export function shortModel(id: string): string {
  const slash = id.indexOf("/");
  return slash === -1 ? id : id.slice(slash + 1);
}
