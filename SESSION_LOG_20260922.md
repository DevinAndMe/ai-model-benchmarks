# Session log — 2026-09-22

## Spinning cat meme — new coding challenge

A fourth sibling to the 09-21 animation trio (`bird-breakdance-animation`,
`escalator-reversal-disaster`, `umbrella-in-high-wind`). Same house rules, same
one-file constraint, same closing section that asks the model what its own page
gets wrong.

### What it adds that the other three do not

- **A state machine.** The other three animate continuously from load. This one
  opens idle, activates on click, and escalates over four further clicks.
- **Sound.** Nothing else in `challenge-defs/prompts/` asks for audio. Under the
  house rules (one file, no CDN, no network) the only route is Web Audio
  synthesis, and the requirement is a vocal loop whose rate tracks the spin.
- **A photoreal opening frame.** Requested explicitly, because the first five
  seconds are the video hook: the page has to read as a photograph long enough
  for the viewer to be wrong about what they are watching, then morph.

### Decisions

- **The meme is never named in the prompt.** The brief describes the behavior
  so every model builds against the same spec and the score measures execution.
  The recall signal is collected separately in a `The reference` section, where
  "I do not recognize it" is stated to be an acceptable answer. Scored: a
  confident wrong identification, not a declared blank. The title in
  `code-probes.json` says "Spinning cat meme"; the model never sees the title —
  `create-challenges` sends `openingPrompt` only.
- **Four escalation stages, with a ceiling.** The other three briefs leave the
  move set fully open, and this one keeps that, but "at least four stages, and
  the last one still watchable" was added so the round is comparable. Without
  it one model stops at two and another strobes.
- **The audio gesture trap is a keep.** A model that constructs the
  `AudioContext` at load and never resumes it in the click handler ships a
  silent page. The prompt says sound starts on the click, so that is the model's
  defect and not the frame's. Mechanical, one grep.

### Frame check, before committing the prompt

`LivePageFrame.tsx:164` runs `sandbox="allow-scripts"`, no `allow` attribute,
page delivered by `src`. Gesture-initiated Web Audio works there; the click
lands inside the frame and supplies the gesture. Nothing needs `allow="autoplay"`
because nothing is allowed to play before the click. The frame also runs one
page at a time ("one page runs at a time" in its idle label), so a round of five
cats does not play over itself.

### Known cost

Audio does not survive a screenshot. The round review, the deck and the
slideshow all drop that axis, so the sound has to be scored live, one column at
a time, with the volume up. `details` on the challenge says so.

### Files

- `frontend/challenge-defs/prompts/spinning-cat-meme.md` — 2,320 chars, against
  1,200–1,800 for the trio. The extra length is the audio requirement and the
  realism direction.
- `frontend/challenge-defs/code-probes.json` — entry 27, `category: craft`,
  `defaultMaxTokens` 64000 matching its siblings.
- `frontend/batch-plans/spinning-cat-meme-2026-09-22.json` — first round.

### Commands run

- `pnpm create-challenges challenge-defs/code-probes.json --dry-run` → 26
  existing skipped, `+ spinning-cat-meme — would create`.
- `pnpm create-challenges challenge-defs/code-probes.json` → created v1.0
  (private).
- `pnpm batch-run batch-plans/spinning-cat-meme-2026-09-22.json --dry-run` →
  5 models, worst case $1.66, of which $0.83 is 2 columns on the batch endpoint.
  `batchApi: true` with `batchMinPricePerM: 3` routes `google/gemini-3.8-flash`
  and `openai/gpt-5.6-sol` to the 24-hour endpoint; Grok 4.7, GLM 5.3 FlashX and
  MiMo-V2.6-Pro run synchronously. `maxSpendUsd` 6.

### Pending

- The round has not been run. `pnpm batch-run batch-plans/spinning-cat-meme-2026-09-22.json`,
  then `pnpm batch-poll` for the two batched columns.
- GLM 5.3 FlashX and MiMo-V2.6-Pro are in this lineup by request, both of which
  failed the 09-21 smoke pass for reasons unrelated to the prompts — MiMo
  returns `content: null` with the reply in the reasoning channel, FlashX spends
  the ceiling on reasoning. `maxTokens` is 120000 here against the 96000 that
  cut FlashX off twice; its output ceiling is 131,072, so this is the last
  budget that can help. Expect the same two empty columns.
