# Round Review — deck redesign

**Date:** 2026-08-09
**Status:** **done.** The punch list below was worked through the same day. The
deck is now its own route, on paper, in a drawn hand, and legible on stream.
**Parent doc:** `docs/design/20260808_META_EVALUATION_AND_ROUND_SLIDESHOW.md` — §6.2 records
what shipped, §6.5 records the authority rule the redesign made mechanical.

This file is kept as the record of *why* each thing changed, because most of the
reasons are non-obvious and at least three of them are bugs that will come back
if the reasoning is lost.

---

## 1. The three decisions taken before building

The original handoff flagged these as "ask first". The host's answers:

| Question | Answer |
|---|---|
| Full-screen, windowed, or fixed stage? | **Its own page**, black ground, paper sheet floating on it. Reasons below. |
| Remotion for the live deck? | **No** — keep it for phase 4, the edited recap. §6.1's reasoning is unchanged. |
| How playful? | Note-paper and an explainer-video hand. **Playful visuals, neutral words** — see §4. |

The host's own framing of the page decision, which drove everything else:

> "Opening it full screen with a light background risks a flash bang effect. But
> I'm also thinking that trying to make it a modal on top of the arena screen
> over-complicates the UI. It makes it easy to accidentally close the slideshow
> if I click outside of it. So I suggest maybe we make it its own page to
> navigate to."

> "I typically don't have the window open as 1920x1080 as I need some space on
> the side for my webcam and the chat. So it's more a width of 1500 or 1600."

Both instincts were right, and each one solved a second problem the host had not
been asked about:

- **"Its own page"** deleted two bug classes rather than one. Beyond the
  click-outside close, it removed the Escape-layering mechanism entirely — the
  deck no longer needs a capture-phase handler and `stopPropagation`, and the
  modal no longer needs its `!presenting` guard. Constraints 3 and 4 of the old
  punch list do not exist any more because the structures they protected do not.
- **"~1500 wide, but streaming at 1080p"** is the argument for a fixed 1920×1080
  stage scaled to fit. The operator's window becomes a true preview instead of a
  different layout, and every chart can be drawn at exact pixel coordinates.
- **"Black background with the note paper on top"** keeps the validated chart
  surface intact. The palette was checked against the paper color, and only the
  surround changed.

---

## 2. What shipped

| | Where |
|---|---|
| Deck on its own route, opened in a new tab from **Present** | `src/app/review/[id]/` |
| Generated paper texture, near-zero-mean, self-measuring | `scripts/make-paper-texture.mjs` → `public/roundreview/paper.png` |
| Shantell Sans (display) + Nunito Sans (body), pinned subsets, no extra axes | `src/app/review/[id]/fonts.ts` |
| Hand-drawn rules, underlines, boxes, circled numbers, marker bars | `src/app/review/[id]/ink.tsx` |
| Type scale that encodes the authority rule | `src/app/review/[id]/deckTheme.ts` |
| Fixed 1920×1080 stage, scaled to fit; stacked-sheet depth | `ReviewDeck.tsx` |
| Judge attribution on the modal's Observations / Errors headings | `RoundReviewPanel.tsx` |
| `/review/` added to the publish-deploy strip list | `scripts/publish-deploy.mjs` |
| `RoundReviewDeck.tsx` deleted; the dead `deckStats` prop chain removed | Arena |
| Second slide: the line-up — company, full tag, blurb, curator note | `ReviewDeck.tsx`, `deckTheme.ts` |
| Host's note moved to the title slide and retitled from "correction" | deck + modal |

**The deck now reads its own data.** It takes a review id and derives stats,
`allScored`, the challenge and the evidence mode from the database, rather than
receiving them as props from the Arena's React state. That is what makes the URL
work on its own — a second tab, a bookmark for the edit, a link that is still
correct weeks later.

---

## 3. Things that cost a round to learn

Recorded because each was found by looking at a rendered slide, not by reasoning:

- **`getBoundingClientRect()` returns the border box.** Measuring the padded
  container to fit the stage sized the sheet to include its own padding, so it
  overflowed the window by exactly that much. The measured element must have no
  padding of its own.
- **Catmull-Rom through a rectangle's corners bulges.** The first hand-drawn box
  was one smoothed loop through eight jittered points and grew a balloon on one
  side and a dent on the other. Four separate edge strokes with a few pixels of
  overshoot at each end is both more correct and closer to how the mark is made.
- **Wobble has to scale with stroke length.** A fixed 1.5px amplitude is a clear
  waver across a 60px rank circle and completely invisible across a 1700px rule —
  the box came out looking like a plain rectangle. Amplitude, bow and segment
  count are all derived from the length now.
- **The value gutter is per chart.** `111.9s` is six glyphs and `12.4k / 5.2k` is
  twelve; the reservation that fits the first clipped the second off the sheet.
- **The podium is the one slide sized by the lineup.** At the sizes that suit a
  three-model podium, six entrants overflowed and painted over the heading. It
  steps down its scale past four entrants, and the slide body clips as a guard —
  a centered flex child taller than its box grows in *both* directions, so an
  over-long slide would otherwise scribble on the header and the host's
  correction.
- **Next's dev-tools badge parks in the bottom-left corner**, directly on top of
  the deck's Arena link. "It disappears in production" is not a fix for an app
  that only ever runs in dev on the host's machine.

---

## 4. The tension that must be respected

The *words* stay neutral and scientific (§2.8 of the parent doc — a hard-won
reversal). The *design* is where the personality lives. The host's own reasoning
for why these do not conflict is worth keeping:

> "I know it might sound like it's not fitting what I said in the earlier session
> — that I want the master comparison of the model results to be scientific and
> serious. But that comment was mostly about leaving out whimsical *language*. It
> seems on YouTube and for the younger generation, it's perfectly fine to have a
> slightly playful visual presentation even if it's serious data, and it helps to
> get eyeballs versus some stuffy corporate look."

This is exactly the split §2.8 already drew when it reversed the jokey copy: "the
material is interesting because the findings are interesting... **note this
applies to the words, not the design**". The typographic grammar keeps them
apart — the drawn display face is the *deck's own voice* (headings, slide titles,
measured values) and the body face carries *other people's words* (the judge's
prose, entrants' verbatim quotes). A hand-drawn face on a judge's paragraph would
make a contestant's claim look like the deck's own conclusion.

---

## 5. Constraints that must not be broken

Updated. Two of the six are gone; the rest still hold.

1. **Numbers come from the database, never from the judge.** `buildDeck()`
   guarantees the `speed` / `spend` / `tokens` slides exist exactly once and
   fills them from `DeckStat`, off the Run rows. The judge's schema has no number
   field to hallucinate into and must not gain one.
2. **Chart color must be re-validated if the surface changes.** Re-run
   `node scripts/make-paper-texture.mjs` — it prints the measurement. Current:
   effective surface `#f7f4ec`, body ink 15.8:1, series 1 4.01:1, series 2
   **2.90:1**. That last is under the 3:1 bar, which is *why* every bar carries a
   direct value label. Never let the chart rest on color alone.
3. ~~Escape peels one layer.~~ **Gone.** No layers.
4. ~~The deck is a sibling of the modal backdrop.~~ **Gone.** It is a route.
5. **The ranking stays sealed until every column is scored** (`rankingLocked`),
   now computed server-side from the runs.
6. **The host's note is on the title slide, on the paper and inside the crop** —
   revised the same day from "on every slide", which was excessive; see §2.9 of
   the parent doc for the reasoning and the cost accepted. It is titled a *note*
   rather than a *correction* because it is not always one. The aside does the
   opposite and lives on the black chrome outside the sheet — it is a line for
   the host to say, not for the audience to read.
7. **New:** `/review/` is admin-only and stripped from the public deploy. Making
   it public means applying the §4 publishing rule (challenge public *and* every
   run in the session public) inside the page — not just deleting the strip line.

---

## 6. Still to do

The deferred phase-2 items from the parent doc, unchanged and still the reason
the deck is in-app rather than a rendered video:

1. **The jump-to-quote button** (§6.3) — read the quote big, then dive into that
   model's response scrolled to it.
2. **Live coding pages on a slide** (§6.3) — four models' pages side by side,
   actually running in the sandboxed iframes. A rendered video can only ever
   show a screenshot of that.
3. **Input media on a slide** (§11.5) — for clip and frame challenges the
   audience probably needs to see what was asked.

Remotion stays parked for phase 4, by decision rather than by default. Its house
rules (`[local path]`) remain a good source of ideas for the in-app look:
never bare `spring()`, never Inter, always `<Texture />`, cut don't dissolve.
