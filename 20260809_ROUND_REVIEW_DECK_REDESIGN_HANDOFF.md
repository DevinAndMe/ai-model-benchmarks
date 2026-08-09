# Round Review — deck redesign handoff

**Date:** 2026-08-09
**Status:** phase 2 exists and works, but looks wrong. This document is the
punch list for making it presentable on stream.
**Parent doc:** `20260808_META_EVALUATION_AND_ROUND_SLIDESHOW.md` — read §2.8
(neutral voice), §6.2 (the deck's intended look) and §6.3 (what the live deck
can do that a video cannot) before starting.

---

## 1. Where this stands

The Round Review is built and running. Phase 1 (the judge) and phase 2 (the
in-app deck) are both live. The judge's *content* is now in good shape — the
neutral rewrite fixed both the tone and a real accuracy problem, and the
regenerated `ad-teardown` round correctly credits the models that honestly
reported hearing nothing while catching one that fabricated a soundtrack.

**The problem is entirely presentation.** The deck was built to the schema and
the constraints, and skipped the part that makes it worth putting on camera.

The operating context, which drives everything below: this is read off a
**1080p Twitch/YouTube stream**, by an audience on a television across a room,
while the host talks over it. It is not read on the operator's monitor.

---

## 2. What was fixed on 2026-08-09 (don't redo these)

| Fix | Where |
|---|---|
| Judge voice made neutral; no jokes, no wordplay, no dramatic framing | `src/lib/roundReview.ts` — `JUDGE_SYSTEM_PROMPT` |
| Hook line no longer a giant bold quote; now labelled "<judge>'s summary" at body scale | `RoundReviewPanel.tsx` |
| "Look at this" → **Observations**; "Faceplants" → **Errors found** | `RoundReviewPanel.tsx` |
| Operator's correction box (`SessionReview.operatorNote`), renders above the judge's words and on every deck slide | schema, `api/reviews` PATCH, `RoundReviewPanel.tsx` |
| **Deck closed when advancing to slide 2** — it was rendered inside the modal backdrop's `onClick={onClose}`, so every click read as click-outside. Now a sibling. | `RoundReviewPanel.tsx` |

---

## 3. The punch list

### 3.1 It is ugly, and that is the main complaint

The deck currently renders as system-font text on a flat cream background with
plain rectangular bars. It reads as a spreadsheet, not as something made for a
broadcast. The parent doc (§6.2) specified a look and the build did not deliver
it:

> "Scratch-paper ground, a comic hand for display type, hand-drawn rules, a bit
> of grain. Bundle the display font through `next/font` rather than a CDN, and
> keep the paper texture in `public/`."

What is wanted, in the host's words: **a subtle note-paper background image**
and **a font that looks a bit hand-drawn**, so the deck stands out as its own
object rather than as more dashboard.

Concrete work:

- **Paper texture.** A real background image in `public/roundreview/`, subtle —
  visible grain and fibre, not a loud scrapbook. It must not reduce text
  contrast; check the body ink against the busiest part of the texture.
- **Display typeface.** Something with a drawn quality for headings and slide
  titles. Load via `next/font/local` or `next/font/google` with **pinned weights
  and subsets** — a bare load pulls every weight. Keep body copy in something
  highly legible; the hand quality belongs on display type, not on paragraphs
  read at distance.
- **Hand-drawn rules and edges.** The dividers and the bar ends are currently
  geometric. An inked rule (SVG path with slight irregularity) sells the whole
  conceit cheaply.
- **The charts need to feel designed.** Right now they are flat divs. Consider
  drawn baselines, a slight texture inside the bars, and value labels set in the
  display face.

**Important tension to respect:** the *words* stay neutral and scientific
(§2.8 of the parent doc — this was a hard-won reversal). The *design* is where
the personality lives. Do not let a hand-drawn font drag jokey copy back in.

### 3.2 Full-screen was not wanted

`Present` currently takes over the entire viewport (`fixed inset-0`). The host
disliked this. Likely reasons worth confirming before choosing a fix: it hides
the arena underneath, it is awkward to capture as a scene in OBS, and there is
no way to see the board and the deck together.

Options, in rough order of promise:

1. **A windowed deck** — large, fixed aspect ratio (16:9), centred, with the
   arena still visible around it. Easiest to frame as an OBS window/crop source.
2. **A fixed-size stage** — render at exactly 1920×1080 and scale to fit, so
   what you see is exactly what the stream gets, with no reflow surprises
   between the operator's monitor and the broadcast.
3. Keep full-screen but add a toggle.

**Ask the host which before building** — this changes the layout work
substantially, and option 2 in particular changes how every slide is sized
(fixed px on a 1920×1080 stage rather than responsive units).

### 3.3 The overview screen should be more scientific

Partly done (see §2), but worth a second pass with fresh eyes. The specific
worry the host raised is worth quoting, because it generalises:

> "When the master model made a mistake in how it judged the round, then that
> mistake will be plastered in super bold font as the very headline, which is
> very risky."

That is the right instinct and it is the same argument as §2.1 of the parent
doc: the judge is a contestant, not an oracle. **Nothing the judge says should
ever be the most visually authoritative element on a screen.** The dashboard's
own facts (measured numbers, the host's scores, the host's correction) may be;
the judge's claims are always attributed and always subordinate. Audit the
modal and the deck against that rule.

---

## 4. Constraints that must not be broken

These are load-bearing and easy to violate during a visual redesign.

1. **Numbers come from the database, never from the judge.** The slide schema
   has no field for a duration, token count or cost. `buildDeck()` in
   `RoundReviewDeck.tsx` guarantees the `speed` / `spend` / `tokens` slides
   exist exactly once and fills them from `DeckStat`, which comes off the Run
   rows. Don't let a redesign start trusting judge-supplied figures.
2. **Chart colour must be re-validated if it changes.** Current palette is the
   `dataviz` skill's categorical slots 1 and 2 (`#2a78d6` / `#eb6834`) against
   the `#faf7f0` paper: CVD ΔE 24.7, normal-vision ΔE 33.6, and orange at
   2.99:1 contrast — under the 3:1 bar, which is *why* every bar carries a
   direct value label. **If the paper texture changes the effective surface
   colour, re-run `scripts/validate_palette.js` against the new surface.**
3. **Escape peels one layer.** The deck binds its `keydown` on the capture
   phase and calls `stopPropagation`; the modal beneath checks `!presenting`.
   Both halves are needed — remove either and one keypress drops the host out
   of the segment entirely.
4. **The deck is a sibling of the modal backdrop, not a child.** See §2. This
   bug will come straight back if the JSX is restructured carelessly.
5. **The ranking stays sealed until every column is scored** (`rankingLocked`).
6. **The operator's correction rides on every slide**, not just the first — a
   viewer joining mid-segment must still see it.

---

## 5. Files

| File | Role |
|---|---|
| `frontend/src/app/benchmarks/[slug]/challenges/[cSlug]/arena/RoundReviewDeck.tsx` | The deck. All of §3.1 and §3.2 lands here. |
| `.../arena/RoundReviewPanel.tsx` | The sidebar rail + the full-screen modal (the "overview screen" of §3.3) + the operator note editor. |
| `.../arena/ArenaView.tsx` | Owns `deckStats`, passed down as the bar-chart source. |
| `frontend/src/lib/roundReview.ts` | Judge prompt, slide schema, validation, quote verification. |
| `frontend/src/app/api/reviews/route.ts` | GET latest / POST run / PATCH operator note. |
| `frontend/prisma/schema.prisma` | `SessionReview`, incl. `operatorNote`. |

Live example to work against:
`/benchmarks/vision-perception/challenges/ad-teardown/arena?session=a16adeda-1691-4780-91a8-5dfafe4609f5`
— six entrants, all scored, one review with a correction note attached, so every
slide type including `podium` has real data.

---

## 6. Suggested order

1. Decide full-screen vs windowed vs fixed 1920×1080 stage (**ask first** — §3.2).
2. Land the paper texture and the display font. This is most of the perceived
   improvement.
3. Redraw the charts in the new visual language, re-validating colour against
   the new surface.
4. Second pass on the overview screen for the §3.3 authority rule.
5. Then the deferred phase-2 items from the parent doc: the jump-to-quote button
   (§6.3) and live coding pages on a slide, which are the reason the deck is
   in-app rather than a rendered video.

---

## 7. Open question worth settling early

**Is Remotion back on the table for the live deck?** The host raised it again.
The parent doc's §6.1 argued no *for live* — latency, a spawn, a render step,
and a failure mode that ends in dead air — and yes *for post-production*, from
the same JSON. That reasoning has not changed and the in-app deck is now built.
Recommend keeping Remotion for phase 4 (the edited recap) and spending the
effort on making the in-app deck beautiful, which is what §3.1 is for. But the
host should make that call knowingly rather than by default.

The house style for the Remotion side, when it happens, is `[local path]`
— and its rules (never bare `spring()`, never Inter, always `<Texture />`, cut
don't dissolve, TypeScript pinned to 5.x) are a good source of ideas for the
in-app deck's look even if nothing is rendered.
