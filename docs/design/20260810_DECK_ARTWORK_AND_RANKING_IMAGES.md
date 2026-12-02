# Deck artwork, and the two ranking images

**Date:** 2026-08-10
**Status:** **Parked before building, deliberately.** Nothing in this document
has been implemented. No images have been generated and no code has been
touched. The idea survives; the shape of it needs more thought, and the reason
is in §2.
**Related:** `docs/design/20260808_META_EVALUATION_AND_ROUND_SLIDESHOW.md` (the deck's
design), `docs/design/20260809_ROUND_REVIEW_DECK_REDESIGN_HANDOFF.md` (the paper-and-ink
redesign, and the authority rule this feature collides with).

---

## 1. Where this came from

The Round Review deck is legible, on paper, in a drawn hand — and entirely
typographic. Every slide is text, rules and bars. The opening idea was small:
put a trophy on the slide that names a winner, in the deck's slightly whimsical
register, using the cheap image generation that already exists in this repo's
orbit.

That opened out into two larger questions, and one of them turned out to be a
design problem rather than an art problem.

---

## 2. The decision: not now, and why

The blocker is not cost or tooling. Both are trivially available (§8). It is
that **the deck currently has exactly one ranking, and the feature needs two.**

The podium slide today shows the judge's ordering with the host's score printed
beside each entrant. That was a good design when the ranking was one object.
The moment artwork enters, a single podium picture has to stand for *something*,
and it is genuinely ambiguous which ranking it depicts — which is the same
ambiguity the deck's authority rule (§4) exists to prevent.

The host's own framing, which is the right one:

> "We have to be careful because the AI generated ranking might differ from my
> own ranking, where I assign my own judgment to the various results."

So the feature is not "add a trophy". It is "present two rankings and let the
audience see the gap". That is a bigger and better feature, and it should be
built once rather than retrofitted onto a decoration.

---

## 3. What to build, when it is built

**A button, pressed after the host has scored every model.** Not part of the
automatic review generation — an explicit act taken once the human judgment
exists. Pressing it adds **two slides** to the deck:

| Slide | Shows | Voice |
|---|---|---|
| The AI's ranking | An image representing the judge's ordering | The judge's read — stamped as such |
| The host's ranking | An image representing the host's own scoring | The deck's own voice — a measured fact |

Two images, two slides, in that order. The second one answers the first, which
is the entire dramatic content of the segment: *the judge said this; here is
what actually happened when a human looked.*

Three things fall out of that shape and are worth writing down now:

- **The enable condition already exists in code.** `allScored` in
  `src/app/review/[id]/page.tsx` — every completed run in the session carries a
  `finalScore` — is exactly "the host has ranked everything". It already gates
  `rankingLocked` on the podium slide, for the related §2.6 reason that reading
  the judge's prediction first would anchor the host's own call. The button is
  the same condition, surfaced as an action.

- **Where the button lives is open.** Scoring happens in the Arena
  (`RoundReviewPanel.tsx`); the deck is a separate route that reads its own data.
  Putting it in the Arena keeps it next to the act that unlocks it. Putting it in
  the deck keeps the deck self-contained. Not decided.

- **Generation must not happen during a presentation.** Ever. It runs at
  authoring time, the result is stored, and the deck renders a stored image. A
  fal round trip is five to fifteen seconds; nobody should be watching a spinner
  on camera. This is the answer to "is ad-hoc generation overkill" — ad-hoc is
  fine, *live* is not.

### What the images must not contain

**No model names baked into the artwork.** Image models letter things
unpredictably and misspell them confidently — `LOGO_PLAYBOOK.md` records a round
of icon candidates that came back as posters with a misspelled slogan. Names,
scores and rank numbers are HTML on top of the picture, where they are correct
by construction and can be re-read from the database weeks later. The generated
image supplies the scene; the deck supplies every character in it.

---

## 4. The constraint this collides with — the authority rule

`deckTheme.ts` and §3.3 of the redesign handoff: **nothing the judge says may be
the most visually authoritative element on a screen.** The judge is a
contestant, not an oracle, and a judging error rendered as the headline is the
channel's worst failure mode. The type scale enforces it by assigning sizes by
*who is speaking*, and every judge-authored slide carries a "…'s read" stamp.

A gold trophy is a strong visual claim. Dropped on the judge's podium slide, it
promotes a prediction to a coronation and breaks the rule that the whole deck was
re-typeset to hold.

The two-slide design in §3 dissolves this rather than working around it: the
judge's picture is stamped as the judge's, the host's picture is the deck's own,
and the audience is shown the disagreement instead of being told there isn't one.
Any single-image version has to answer this question again from scratch.

Three alternatives were considered and are recorded so they are not re-derived:

1. **Small ink trophy at rank 1** on the judge's slide — subordinate by size and
   color, reads as a doodle rather than an award. Cheapest; still puts a winner's
   mark on a contestant's opinion.
2. **Agreement-gated trophy** — trophy only when the host's top score matches the
   judge's first place, a different mark when they disagree. Makes the art carry
   information rather than decoration. Superseded by §3, which shows the same
   information more directly and does not require the viewer to know the rule.
3. **Trophy on a separate host's-call slide** — closest to what §3 became, and
   the seed of it.

---

## 5. The thumbnail is the real prize, and it changes the brief

The strongest argument for this feature is not the livestream. It is that these
images become **source material for the permanent YouTube video's thumbnail**,
where a picture of a podium with recognizable model characters is worth
considerably more than a screenshot of a bar chart.

That reframes the requirement, and the two are in tension:

| | Deck art | Thumbnail source |
|---|---|---|
| Size on screen | small, a spot on the sheet | fills 1280×720 |
| Composition | quiet, subordinate to type | one clear subject, readable at phone size |
| Palette | deck ink on warm paper | high contrast, saturated |
| Crop | none | survives a hard crop with a face and large text laid over it |

So a tiny ink stopwatch is good deck furniture and useless as thumbnail source.
**The two ranking images are the assets that serve both**, which is a good reason
to build those first and the decorative set later or never. Generate them large
and full-bleed, keep the original render (not just the deck-sized crop), and
leave headroom in the composition for thumbnail lettering.

The site's own logo is already *three friendly robots on a winners' podium under
a spotlight, confetti falling* (`frontend/_admin/brand/README.md`). That is the
style anchor — the ranking images should read as the same world as the channel's
icon, which is free brand consistency and one less decision.

---

## 6. Publishing: what already works, and what does not

Verified against `frontend/scripts/publish-deploy.mjs` on 2026-08-10.

- **Static art publishes for free.** `public` is on `PUBLISH_PATHS`, and the
  script copies git-tracked files. Anything committed under
  `frontend/public/roundreview/` reaches Vercel with no extra step. The paper
  texture already travels this way.

- **Per-session images should not be static assets.** The two ranking images
  belong to one review, not to the app. They should go through the existing S3
  path — `storeGeneratedImage()` in `src/lib/s3.ts`, which is what arena
  artifacts already use — and be referenced by URL. Those URLs are public
  already, so there is no publish step to remember and no way to forget one.

- **The deck itself is not public.** `/^src\/app\/review\//` is in
  `EXCLUDE_PATTERNS`, so the whole route is stripped from the Vercel deploy. It
  runs only on the host's machine. **Publishing artwork does not publish the
  deck**, and making the deck public is a separate job: the §4 publishing rule
  (challenge public *and* every run in the session public) has to be applied
  inside the page, not merely by deleting the strip line. Constraint 7 of the
  redesign handoff says this and it still holds.

  This is worth restating because it is easy to assume otherwise: today, images
  generated for the deck are visible to the host and to the stream, and to
  nobody on the public site — unless they are also used somewhere that *is*
  public.

- **The one idea that puts generated images on the public site today** is
  per-challenge cover art: a drawn illustration per challenge, used on the deck's
  title slide *and* as the thumbnail on public challenge cards. Not requested,
  recorded as the obvious adjacent move.

---

## 7. The other artwork ideas

Kept in rough value order. None of these were committed to; they are the menu
this discussion produced.

1. **Slide-type spot marks.** One small drawn motif per slide type in the corner
   of the sheet — stopwatch for speed, coins for spend, beads for tokens,
   magnifier for the watch-out list, banana peel for a faceplant, a quote mark, a
   closing mark. Best value per cent: it makes each slide identifiable at a glance
   on stream, it is pure decoration so it cannot make a claim, and it is exactly
   the "playful visuals, neutral words" split §4 of the redesign handoff endorses.
   Useless as thumbnail source (§5).

2. **The podium tableau.** Three robots on the winners' podium, matching the site
   logo. This is the §3 artwork, and the one with thumbnail value.

3. **Paper furniture.** Coffee-cup ring, paperclip, tape at the sheet corners, a
   margin arrow, a star. Sells "a thing a person made" rather than "a panel".
   Cheap, zero risk, no semantics.

4. **A sealed stamp** for the locked-podium state, which is currently a bare
   paragraph explaining why the ranking is withheld. A drawn wax seal would carry
   that better than the sentence does.

5. **Per-challenge cover art** — see §6.

6. **Entrant characters.** A stable drawn character per model id, so the same
   model is recognizable across episodes. Charming for a recurring series, and
   the riskiest on the list: a generated character standing in for a real
   company's model edges toward inventing branding for someone else. If it
   happens, keep them generic and always adjacent to the real model name.

---

## 8. Tooling that already exists — do not write new generators

| Need | Use |
|---|---|
| Cheap image generation | `[local path]` — fal z-image/turbo, ~$0.006 per 1024² image, `--emit-json` for machine-readable output |
| Better composition / style-locking a set | `generate_image_via_fal_ai_nano_banana.py` in the same folder — `--model lite`, and `--image-input` re-uses a chosen render as a style reference, which is how a set of eight stays consistent |
| How to prompt without wasting rounds | `[local path]` — read it first, every rule in it is a correction of something that actually went wrong |
| Calling a generator from the app | `src/lib/scriptModels.ts` already spawns `uv run <script>` and parses the `@@RESULT_JSON@@` sentinel. A deck-art path should reuse this, not reinvent it |
| Storing the result | `storeGeneratedImage()` in `src/lib/s3.ts` |

Environment on the host's machine, checked 2026-08-10: `FAL_KEY` is set in the
shell and `uv` 0.6.14 is on PATH. Nothing needs installing.

The playbook's house rules apply to this work as much as to an icon, and two of
them decide the process:

- **Generate a spread across several directions and let the human pick.** Do not
  auto-pick — the reason a mark is wrong is usually taste, and taste is not
  visible from a contact sheet in a terminal. Candidates render to a compare page
  opened in a browser.
- **Never commit candidates.** `_admin/` is outside `PUBLISH_PATHS` *and* in
  `EXCLUDE_PATTERNS`. Keep exploration renders there, untracked.

For this deck specifically, the compare page should render candidates **on the
actual paper texture at deck scale**, not on white. The whole question is whether
a drawing sits on that sheet, and a render judged on a white background answers a
different question. This is the same reasoning as the playbook's "judge at 16px,
in a browser" rule.

---

## 9. Traps recorded in advance

Reasoned rather than measured, so verify on the first render — but they are the
things most likely to cost a round.

- **A drawing on a white background will sit on the paper like a sticker.** The
  fix is `mix-blend-mode: multiply` so the white drops into the paper and the
  grain shows through the ink. **But the deck's sheet will probably defeat it as
  currently built:** the paper background is painted on the ancestor of the
  `transform: scale()` element in `ReviewDeck.tsx`, and a transform creates a
  stacking context, which isolates blending. An image inside the stage would
  blend against a transparent backdrop and stay white. The self-contained fix is
  an art component that paints its own paper ground immediately behind the
  image, so the blend happens locally and the deck's sheet structure is not
  touched.

- **The model will draw its own frame.** Renders come back as a rounded tile with
  white outside the corners. Prompting against it works about half the time. Crop
  to the largest centered square with no white corner — 5% a side typically, 15%
  for a render that drew itself small inside its own frame.

- **The model will letter the image unless forbidden outright.** Say it in the
  prompt, and name the single glyph exception if one is genuinely needed. See §3.

- **Anything generated is a decoration, never a claim.** Constraint 1 of the
  redesign handoff — numbers come from the database, never from the judge —
  extends to pictures. An illustration that appears to assert a result is the
  same failure as a hallucinated number, and harder to spot.

---

## 10. Still to decide

1. Where the button lives — Arena review panel, or the deck (§3).
2. Whether the two ranking images are generated once and stored, or regenerated
   on demand when the host re-scores. Re-scoring after generation is the obvious
   way for the stored image to go stale and start lying.
3. Whether the host's-ranking slide replaces the existing podium slide's score
   column or sits alongside it.
4. Full-bleed image slides or an illustration on the paper sheet. Full bleed is
   better thumbnail source (§5); the sheet is the deck's established language.
   These may want to be the same asset used two ways.
5. Whether the decorative set (§7 items 1, 3, 4) is worth doing at all, given
   that it carries none of the thumbnail value that motivates the feature.
