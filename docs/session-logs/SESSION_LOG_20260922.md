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

## Dev server died on one arena page — one bad byte in the DB

The symptom: opening
`/benchmarks/coding/challenges/escalator-reversal-disaster/arena?session=51fe8136-1cce-4d0b-803e-d01d201e9863`
killed `pnpm dev` outright. Terminal exit code 1, no Next.js error page, no
stack — the last line was a Rust panic:

```
thread '<unnamed>' panicked at libsql-0.9.30/src/value.rs:237:40:
called `Result::unwrap()` on an `Err` value: Utf8Error { valid_up_to: 10, error_len: Some(1) }
```

### Cause

`Run.errorMessage` on rowid 865 held `Abandoned \x97 the batch-run process was
terminated by the shell...`. `0x97` is the cp1252 em dash, not UTF-8. The
libSQL driver converts every TEXT value it reads into a Rust String with an
`unwrap()`, so an invalid byte is a native panic, not a catchable error — it
takes the Node process with it. `valid_up_to: 10` is the offset of the byte,
which is the only clue the panic gives.

The row is a column of the 02:53 spinning-cat/escalator round that was marked
abandoned by hand after a batch-run was cut off. The em dash was typed into a
shell argument, and the Windows console encoded it as cp1252 on the way into
the DB. Nothing in the app writes this way; ad-hoc repair commands do. For
anything with a character outside ASCII, use a heredoc or a script file rather
than a `node -e` / `-Command` argv string.

### Fix

- Backed up first: `[local path]`
  (sqlite `.backup`, so the WAL is included).
- Rewrote the value as cp1252→UTF-8. Text unchanged, bytes now `\xe2\x80\x94`.
- Full scan of all 123 text columns across 13 tables: that row was the only one.
- Page loads: 200, five columns restored, `[perf] arena:... 105ms columns=5`.

### New: `pnpm check-db-utf8`

`frontend/scripts/check-db-utf8.ts`, `-- --fix` to rewrite what it finds. Reads
raw bytes by casting each column to BLOB, because a plain SELECT hands back an
already-mangled JS string and hides the thing being looked for. A value that
genuinely contains U+FFFD (one model wrote one, `Turn.rawResponse` rowid 94) is
not a hit — it re-encodes byte for byte.

`scripts/node-sqlite.d.ts` declares the slice of `node:sqlite` the script uses.
`@types/node` is pinned at 20 here, which predates the module; the runtime has
it. Delete that file when the types catch up.

## Spinning cat → Oiia Cat, v2.0

The v1.0 round produced cats that rotated in place on the carpet. The brief said
"spins on its vertical axis" and that is what came back. What was wanted is the
lift: the cat off the floor, spinning in midair, escalating.

### Change

`frontend/challenge-defs/prompts/spinning-cat-meme.md`, prompt bumped 1.0 → 2.0.

- New `The reference` section at the top of the prompt names the **Oiia Cat**,
  spells the loop out as "oiia oiia oiiaiooooiai", and describes the cream-and-
  white cat staring down the lens, the acceleration into a blur, the vocal
  climbing with the spin, and the lift off the floor.
- The build section now requires the cat to leave the floor and spin in midair,
  and asks for escalation that is crazier rather than only faster. Stage four is
  aimed at the page someone sends to a friend. The "not a strobing white
  rectangle" floor stays.
- The `The reference` *answer* section is gone. It was the recall probe, and
  naming the meme killed it. Its question moved into the notes as "what you did
  to make it read as the Oiia cat rather than as a cat that rotates" — five
  bullets now instead of four.
- Unchanged: the photoreal opening frame, the four-stage minimum, the Web Audio
  synthesis requirement, mute, and the house rules.

`code-probes.json`: description says lift-off and names the meme; review note 4
now says four speed settings of one spin is one idea shown four times; note 5 no
longer describes a recall probe and instead says what to check — cat off the
floor, face blurred out at speed.

### Commands

- `pnpm check-prompt-drift` before the edit — no drift, 73 prompts matched.
- `cp dev.db [local path]` before the write.
- `pnpm create-challenges challenge-defs/code-probes.json --update` —
  `spinning-cat-meme` prompt bumped to v2.0, the other 22 metadata only.
- `pnpm check-prompt-drift` after — no drift.

### Pending

- v1.0 answers were built against a different brief. They are not comparable to
  a v2.0 round on the spin, only on the opening frame and the audio.
- Not re-run yet. `frontend/batch-plans/spinning-cat-meme-2026-09-22.json` still
  points at the challenge and needs no edit to run v2.0.

## First v2.0 round: Opus 5.5, batch endpoint

`anthropic/claude-opus-5.5` was listed on OpenRouter at 16:32 UTC today —
already in the catalog, `availableOnOpenRouter=1`, $4/M prompt, $20/M
completion, 128k max output, 1M context. Its description calls it the flagship
for reasoning, coding and long-horizon agentic work, succeeding Opus 5, so it is
the right kind of model for a one-file animation build.

Plan: `frontend/batch-plans/spinning-cat-meme-2026-09-22-opus-5.5.json`. One
item, one column, `maxTokens: 120000` to match the 09-22 round so the two are
comparable, `effort: default`, `batchApi: true`, `batchMinPricePerM: 3` — at
$20/M output Opus 5.5 clears that gate, so the column went to the 24-hour
endpoint at half price.

- Dry run: worst case $1.20 batched against $2.40 synchronous, ceiling $4.
  Version resolved to v2.0, which is the point of running it now.
- Submitted 12:44:44. Session `65931746-101d-4b45-af8b-51403ecf5935`,
  batch `batch-1790095483-AOBG3zO8qysEOskKJSFG`.
- First poll at 12:44:54: `in_progress · 0/1 done`. Nothing is wrong; the
  endpoint answers within 24 hours.
- Ledger: `frontend/data/batch-runs/spinning-cat-meme-2026-09-22-opus-5.5.json`.

Arena round:
`/benchmarks/coding/challenges/spinning-cat-meme/arena?session=65931746-101d-4b45-af8b-51403ecf5935`

### Pending

- `pnpm batch-poll` to collect it. The run is recorded as `queued` and poll
  finds it by that, so closing the terminal costs nothing.
- Score it against the v1.0 round on the lift specifically: cat off the floor,
  face blurred out at speed, four stages that are four ideas.
- Audio has to be checked live with the volume up; it does not survive a
  screenshot.

## Opus 5.5 plan: taking columns back off the batch endpoint

`frontend/batch-plans/opus-5-5-2026-09-22.json` sent Opus 5.5 into five
existing rounds with `batchApi: true`, one batch per column, submitted
16:49 UTC. Ledger: `frontend/data/batch-runs/opus-5-5-2026-09-22.json`.
Wanted sooner after all.

### Attempt: cancel two batches and rerun them synchronously

Wrote `frontend/scripts/batch-unqueue.ts` to cancel idle batches, mark their runs
failed and extend the rounds synchronously. It used the existing `cancelBatch`
in `src/lib/openrouterBatch.ts`, which had never been called.

- `pnpm batch-unqueue ... --limit 2 --anyway --run` at 16:58 UTC: the cancel
  returned HTTP 404 on both batches (cybertruck-rally, bird-breakdance-animation).
  No run was touched, no sync plan was written.
- OpenRouter's batch docs (openrouter.ai/docs/batch-quickstart) list submit,
  list, get and delete. There is no cancel, and delete refuses an in-flight batch
  with 409. A submitted batch cannot be taken back.
- Script and its package.json entry removed. `cancelBatch` now carries a comment
  saying the endpoint 404s.
- `pnpm batch-poll` at 16:57 UTC collected two-kilobyte-wonder: $0.13,
  3,181 chars, 8 minutes after submission.
- DB backup taken before the attempt, unused:
  `[local path]`.

### Pending

- Four Opus 5.5 columns still queued (cybertruck-rally, bird-breakdance,
  escalator-reversal, umbrella-in-high-wind), plus the spinning-cat column.
  Collect with `pnpm batch-poll` (or `--watch`).

## 14:10 — spinning-cat-meme budget raised to 200,000

- Asked: arena for `spinning-cat-meme` should allow up to 200k tokens by default.
  An Opus 5.5 run (120k plan budget) is still in flight and was left alone.
- App ceiling was 128,000 (`MAX_OUTPUT_TOKENS_CEILING` in `lib/openrouter.ts`,
  mirrored in `lib/tokenBudget.ts`). Raised both to 200,000.
- Catalog caps checked: opus-5.5 128,000, gpt-5.6-sol 128,000, mimo-v2.6-pro and
  glm-5.3-flashx 131,072, gemini-3.8-flash 65,536, grok-4.7 450,000. Opus 5.5
  cannot use more than 128,000 regardless of the challenge number.
- Added `resolveMaxTokens()` (openrouter.ts): app clamp, then the model's
  `maxCompletionTokens`. Used in runModel/runModelStream and in `prepareRun`
  (so batch bodies and `Run.maxTokensUsed` carry the sent number).
- `challenge-defs/code-probes.json`: `defaultMaxTokens` 64000 → 200000.
  `reviewMaxTokens` left at 64000 (judge budget).
- DB: backed up to `[local path]`,
  then updated only this row via sqlite. Did not run `create-challenges --update`
  because it re-syncs all 27 challenges in the file.
- Pending: Turso/live snapshot not touched.

## 17:35 — GPT-6 Sol Pro and Luna Pro plan

- Source: `frontend/openrouter-model-lineup-changes/20260922-1729.md` (10 added,
  incl. `openai/gpt-6-sol-pro` + `openai/gpt-6-luna-pro` and their `:batch` rows).
- Plan: `frontend/batch-plans/gpt-6-sol-luna-pro-2026-09-22.json`. Both models,
  base slugs (the batch code sends base slugs; `:batch` rows are for estimates).
- Rounds: spinning-cat-meme v2.0 (`65931746-…`, the Opus 5.5 round, 200,000
  tokens), plus the three coding rounds from the Grok 4.7 plan:
  two-kilobyte-wonder, cybertruck-rally, drop-the-slinky (120,000 each).
- `batchApi: true`, `batchMinPricePerM: 0.25`: Luna Pro is $0.50/M output, below
  the default $3 gate, so it would otherwise run synchronously.
- Dry run: 8 columns, all batch, worst case $2.94 (vs $5.89 synchronous).
- Not submitted. Batches cannot be cancelled once submitted.

## 19:00 — batch-run refuses malformed plans

- Cause of the stray models in umbrella-in-high-wind round `8d40774d-…`
  (gpt-6-sol-luna-pro plan, item 3): `"challenge"` + `"add"`. `add` is read only
  for extendSession, so the item fell back to the saved Arena preset.
- New `frontend/scripts/batchPlanShape.ts` (`planShapeProblems`), called in
  batch-run before the reaper and the DB. Refuses: unknown keys (with
  did-you-mean), `add` on non-extend items, extend without `add`, extend with
  `lineup`, challenge without `lineup` (`"preset"` must be written out),
  plan-level `maxTokens`, wrong types, non-`vendor/model` ids, duplicate ids,
  the same model added to the same session by two items. Comment keys (`_…`,
  `…__comment`) pass. No --force override.
- Also: unknown CLI flags refused (`--dryrun` would have spent the plan),
  invalid JSON gets a clean message, and after resolution every resolved
  model must be in `OpenRouterModel` and not retired (manual rows exempt).
- Swept all 91 plans: only `gpt-6-sol-luna-pro-2026-09-22.json` item 3 fails
  (already ran; left for the user). `example.json` updated to name lineups.
- Tested: 12-problem bad plan (exit 2), `--dryrun` (exit 2), broken JSON
  (exit 2), typo'd model id via dry run (exit 1). tsc clean for both files.
