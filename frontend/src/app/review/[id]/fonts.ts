// The deck's two typefaces.
//
// §6.2 of the design doc asks for "a comic hand for display type", bundled
// through `next/font` rather than a CDN, and §3.1 of the redesign handoff adds
// the constraint that matters: **pinned weights and subsets — a bare load pulls
// every weight.**
//
// Both of these are variable fonts, which is the pinned case done properly: one
// file covers the whole weight range, and `next/font/google` requests only the
// `wght` axis unless told otherwise. Shantell Sans in particular also ships
// BNCE, INFM and SPAC axes; naming them in `axes` would fetch a much larger file
// for wobble we do not use. Leaving `axes` off is the pin, not an omission.
//
// `subsets: ["latin"]` is the other half — both faces carry Cyrillic and
// Vietnamese coverage this deck will never render.
//
// The division of labour is the design's grammar, and it is worth stating
// because it is easy to erode: **the display face is the deck's own voice**
// (headings, slide titles, measured values) and **the body face carries other
// people's words** (the judge's prose, entrants' verbatim quotes). A hand-drawn
// face on a judge's paragraph would make a contestant's claim look like the
// deck's own conclusion, which is exactly what §3.3 forbids.

import { Shantell_Sans, Nunito_Sans } from "next/font/google";

/** Marker-drawn display face. Reaches 800, which is what keeps a heading solid
 *  on a television across a room. */
export const deckDisplay = Shantell_Sans({
  subsets: ["latin"],
  display: "swap",
  variable: "--deck-display",
});

/** Body face: humanist, rounded enough to sit on paper, legible at distance. */
export const deckBody = Nunito_Sans({
  subsets: ["latin"],
  display: "swap",
  variable: "--deck-body",
});

/** Both variable classes, for the deck's root element. */
export const deckFontVars = `${deckDisplay.variable} ${deckBody.variable}`;
