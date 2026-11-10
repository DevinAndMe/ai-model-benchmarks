# Session log — 2026-11-09

## Muse Ember vs. Crouton Alpha

`meta/muse-ember` appeared in the 13:44 sync (`frontend/openrouter-model-lineup-changes/20261109-1344.md`):
$0.10 in / $0.50 out per M, 1,048,576 context, 943,718 output, audio + video input. Its description matches
Crouton Alpha's ("work agents repeat all day"). `stealth/crouton-alpha` is still live as of that sync
(availableOnOpenRouter=1). No source found that links the two (web search 2026-11-09). OpenRouter's compare
page shows Ember at a median 204 tok/s and Crouton at 11 tok/s.

Ember endpoints: Meta only, at the catalog price (`/api/v1/models/meta/muse-ember/endpoints`).

Plan: `frontend/batch-plans/muse-ember-crouton-plans-2026-11-09.json`, built from the five 11-03 Crouton plans.
- 3 fingerprint rounds (take 1, temp 1.0, 16k), 14 coding rounds extended at default, 14 own rounds at effort=max.
- Johanna's limit: $0.50 total. maxTokens 16,000 on every item (Crouton used 628,000). Crouton's outputs:
  default 117–6,308 tokens, max 761–9,581. She suggested 10k. 16k was chosen so the 9,581 one wouldn't
  nearly clip, and the plan's worst case is $0.25 even if every run hits the cap. maxSpendUsd 0.30.
- Dry run: worst case ≤ $0.2500 for 31 runs.

Comparisons to make afterward: reasoning-summary format (gerunds joined with no spaces), visible chars per
output token (Crouton 3.89, Wonder 2.96), reported vs. billed reasoning tokens, fingerprint nearest neighbor,
finishReason 'length' count.

### Run result, stopped at item 19 of 31 (14:04)

- Fingerprints (3): answered, 637–936 reasoning tokens each, $0.0004–0.0006.
- Coding at default (14): 13 of 14 spent 15,998 reasoning tokens and returned an **empty answer**,
  finishReason `length`, status `completed`. Only the-contradictory-spec answered (13,470 reasoning, 8,175-char answer).
- Max (escalator-reversal-disaster): empty too, same 15,998 reasoning. Stopped the batch there.
- TaskStop left three batch-run node processes alive (PIDs 22908, 23236, 2188); killed them by hand.
- dropped-garden-hose-whip max run (`cmw9mrtrn0011osunxyxdvcm9`) was in flight when killed; marked
  `failed` in dev.db after backing up to `[local path]`.
  It may still have been billed (~$0.008).
- Recorded spend: 19 runs, $0.124. Ceiling to $0.50 left: ~$0.37.

Finding: Ember reports and bills its reasoning (15,998 tokens), where Crouton reported 53–289 on the same
rounds and still answered within 2k–9.6k total output. So either Crouton hid its thinking from the
token count (free model, nothing billed), or the two models differ. Reasoning summaries use the same format
(gerund sentences joined with no spaces), but that format is shared by Wonder and Spark 1.2/1.3.

Pending: Johanna decides the re-run cap and whether to delete the 14 empty Ember columns before re-running
(re-adding Ember to those rounds needs --force and would leave a duplicate column).

## Claude Fable 5.2 prep (14:15)

- `pnpm db:sync-models` → `frontend/openrouter-model-lineup-changes/20261109-1415.md`: +1 `anthropic/claude-fable-5.2`,
  $8/$40 per M (Fable 5.1 is $10/$50), 1M ctx, 128k out, text+image+file in, Anthropic the only endpoint,
  no `:batch` variant yet, catalog description empty. OpenRouter created 2026-11-07.
- Plan `frontend/batch-plans/claude-fable-5.2-default-coding-2026-11-09.json`, built from
  `particle-1-vs-deepseek-1017-2026-10-28.json`: 17 default coding rounds (128k) + 3 fingerprint rounds (16k, temp 1.0). Sync.
  maxSpendUsd 45 is a placeholder until Johanna sets the budget.
- Dry run: worst case ≤ $89.06 for 20 runs.
- Expected, per `20260921_ESTIMATING_COSTS_FOR_BATCH_RUNS.md`: field-average output on these 20 sessions sums to 528k
  tokens (~$21.50 with input). Using Opus 5.5's output where it ran (11 rounds) and field average elsewhere: 956k (~$38.70).
  Earlier Fable data points: 5.1 cybertruck 51,307 out (Opus 5.5 87,839); Fable 5 two-kilobyte 20,979 (Opus 12,821);
  5.1 the-same-soldier hit length at 40k and 60k.
- **OpenRouter balance: $3.90.** Not enough for the plan. Not run. Waiting on Johanna for a top-up or a subset.
- Johanna: only a few coding tests for now, the 5 from the qwen first-5 plan. Plan
  `frontend/batch-plans/claude-fable-5.2-coding-first-5-2026-11-09.json` (escalator, bird, slinky, cybertruck, two-kilobyte; 128k; sync;
  maxSpendUsd 14). Dry run worst case ≤ $25.62. Expected $6.35 (field average) to $12.20 (Opus 5.5's output).
  Not run: balance $3.90 covers neither figure.
- Johanna asked for 4 rounds instead: escalator, cybertruck, spinning-cat, tablecloth. Plan
  `frontend/batch-plans/claude-fable-5.2-coding-four-2026-11-09.json` (128k, sync, maxSpendUsd 16). Dry run worst case ≤ $20.50.
  Expected $5.82 (field average) to $14.87 (Opus 5.5's output). spinning-cat: Opus 5.5 hit length on all three of its runs
  (120k, 64k, 128k) and Sonnet 5.5 at 128k, so Fable 5.2 will likely spend the full $5.12 there. Not run, waiting on Johanna.
- Balance topped up to $20.90. Johanna: run escalator only first, as a cost probe. Plan
  `frontend/batch-plans/claude-fable-5.2-escalator-2026-11-09.json` (128k, sync, maxSpendUsd 5.5, worst $5.12). Started.
- Johanna: never retry; always default to `retries: 0`. Set `retries: 0` in all five Fable 5.2 plans, changed
  `frontend/scripts/batch-run.ts` default from 1 to 0 and updated `20260814_BATCH_RUNS.md` §9. The escalator run was already
  started with retries 1 (loaded at start). Watch armed to kill it if a retry line appears.
- If escalator costs < $2, run `frontend/batch-plans/claude-fable-5.2-umbrella-2026-11-09.json` next (expected $1.35–$3.67, worst $5.12).
- Johanna: wire in a brief break so a stop can land before money moves; once a request is sent, let it run.
  batch-run now counts down `breakSeconds` (default 5) before each item; `pnpm batch-stop <plan>` (new
  `frontend/scripts/batch-stop.ts`) writes `data/batch-runs/<plan>.stop`; Ctrl-C mid-request finishes the request first,
  a second Ctrl-C quits. Retries are skipped once a stop is requested. `breakSeconds` added to batchPlanShape.ts.
  Doc: `20260814_BATCH_RUNS.md` §9. Tested: scratch plan with breakSeconds 20, batch-stop during the countdown →
  "stopped by request before pick-ten-random-things", 0 runs created, stop file removed. Ctrl-C path not tested.
- Replaced the escalator kill-on-retry Monitor with a report-only one.
- Found a second retry layer: composite runs tried each failed question 3 times (`COMPOSITE_ATTEMPTS`, added 2026-11-04 in
  f20ddd7). It fires only on thrown provider errors, never on empty or token-exhausted answers (those are stored as empty
  Turns). 3 attempts did not save the 11-04 DeepInfra 429 (52 questions left unanswered) or the 11-06 Crusoe 429. Johanna:
  set it to 1 unless needed. Set to 1; gaps go through `pnpm composite-run <plan> --fill`.

### Fable 5.2 escalator result (14:46)

- Run `cmw9nej7y0000pgund3l5kw6k`: **$5.12**, 24m17s, 593 in / 128,000 out, all 128,000 reported as reasoning,
  **empty answer**, finish `length` (native `max_tokens`), Anthropic. Status `completed`. No retry fired.
- Reasoning summary is 131,085 chars and ends "Still writing the simulation code ... Still writing the `ctlUp` function":
  the code was being drafted inside the thinking and never reached the answer.
- Effort was provider default. Fable 5.1's coding runs that answered were at effort medium (cybertruck 51,307 out).
- Over Johanna's $2 bar, so umbrella was not started. Balance after: $15.78.
- Johanna read the expected ranges as cost maximums and would have skipped Fable at $5. Rule saved: every pre-run quote leads
  with the worst case at the token cap; expected figures come after, labeled as guesses.
- Fable 5.2 next step (her call): wait for a `:batch` variant (worst case $2.56/round) and try `effort: medium`.
- `anthropic/claude-fable-5.2:batch` is listed ($4/$20 per M). Synced. Plan
  `frontend/batch-plans/claude-fable-5.2-escalator-batch-medium-2026-11-09.json`: escalator as its own round, effort medium,
  128k, batchApi. Dry run: worst case ≤ $2.56 (sync would be $5.12). Not run, waiting on Johanna.

### Fable 5.2 escalator second try, batch API at effort medium (17:31)

- Token cap can't go above 128,000 (Fable 5.2 `maxCompletionTokens`). Fable rejects `budget_tokens`, so effort is the only way to leave room for the answer.
- `anthropic/claude-fable-5.2:batch` appeared in the 22:24 UTC catalog sync ($4/$20 per M).
- Dry run: 1 column on the batch API, worst case $2.56 (about $2.82 if it overshoots the cap by 10%). Johanna's limit: $4.
- Submitted `frontend/batch-plans/claude-fable-5.2-escalator-batch-medium-2026-11-09.json`:
  batch `batch-1794263507-yqQGmmZmm82v1I3aeolT`, Arena session `c83b67b7-dc39-427a-ac1c-af53c43feee8`.
  Can't be cancelled. Results within 24h.
- Standing rule from Johanna, saved to memory: every Fable model runs at `effort: "medium"`, set explicitly. Never leave the effort empty.
- Pending: `pnpm batch-poll` to collect it, then check response length and `Run.reasoningEffort = medium`.

### batch-run refuses Fable without effort medium (Johanna's request)

- `fableEffortMissingPhrase` + `isFableModel` in `frontend/src/lib/reasoningEffort.ts`, called in `resolveItem` in `frontend/scripts/batch-run.ts` after effort parsing.
- Rule: any `claude-fable-*` in an item's models needs effort `medium`. Any other effort (or none) passes only if the plan `name` or item `label` contains `effort: <value>` (`effort: default` for none). Reads the plan's value; the challenge default doesn't count.
- Verified with 6 dry-run plans in the scratchpad: medium passes; no effort refused; high + "effort: high" in name passes; default + "effort: default" in label passes; high + "effort: default" in name refused; Opus with no effort unaffected. eslint and tsc clean.
- Now refused as written (unrun or historical, left unchanged): claude-fable-5.2-coding-first-5, -coding-four, -default-coding, -escalator, -umbrella (all 2026-11-09, no effort).
- Documented in 20260814_BATCH_RUNS.md §7.

### Fable 5.2 escalator (medium) review: why it looks bad (18:45)

- Run `cmw9u5zjx000080unbwz5ne0h`: effort medium, 593 in / 113,767 out, finish `stop`, $2.28, answered (30.5 kB).
- Johanna's recording: `[local path] Recordings\Screen Recording 2026-11-09 183905.mp4` (12.4 s).
  Contact sheet at 2 fps: riders stand ~2 s, start stumbling at 2–4 s with the belt still UP, most are down by ~8 s; reverse pressed ~9 s.
  The pile forms before the button.
- Response + prompt dumped to the scratchpad; running the page's JS headless in Node to measure per-figure steps and falls.
- Headless harness (scratchpad `sim/run.js`, `sim/trace.js`): extracts the page's `<script>`, stubs DOM/canvas, seeds Math.random,
  string-replaces instrumentation into the page's own code. Belt left forward, never reversed, 10 s:
  - baseline 25–33 falls (seeds 1–3); contacts off 34; belt stopped 25; flat floor stopped 34; flat floor moving 36.
  - friction ×10: 34. Reflex off: 25. No foot reaction from hip push: 32. Swing-foot speed 650→150: 25–33. ITER 3→12: 27–34.
  - Riders take ~100 reflex steps in the first 2 s (uphill 54–69, downhill 27–56). Idle stance steps: 0.
  - Traces: feet hover 0.1–8 px over the tread and slide; leg stretches to 39.8 px against a 38 px limb; on a stopped flat floor the hip
    reaches 99 px/s forward in 0.05 s (cap 210–320 px/s²), runs 20 px ahead of the feet, steps chase it, figure falls.
  - Contact corrections per 0.5 s: ~540 while standing, 6–21k once piles form.
- Verdict: the balance controller can't hold a figure upright; the pile in the video formed before reverse. The answer says "I wrote this
  without running it" and predicts a "rare" unprovoked fall. Collisions are not the cause of the falls.
- Memory updated: fable_52_burns_ceiling_thinking.md.

### Ripple65B deck recovery (Johanna deleted the folder before backing it up)

- Not in [local path], the S:/F: recycle bins, or [local path]. S: is a Samsung 980 PRO SSD (TRIM), so undelete is unlikely.
- Rebuilt 13 files from Claude Code transcripts (Write inputs + Edits, Read outputs for gemini.py / gemini_brief.md / REACTION_TREATMENT.md)
  with scratchpad `recover_ripple.py` into `[local path]`.
  Sessions: d76c5701 (deck tooling, 11-06) and d20df8b7 (export_stats.py). Generated index.html, Gemini threads and renders are not in them.

### Fable 5.2 vs. Opus 5.5 escalator review deck ([local path])

- Opus 5.5 escalator run `cmucwt6690003gkun2r4rdztx` compared on its own code (analysis/cmp.js, 5 seeds): 9–18 falls before reverse
  (0–2 on the incline) vs Fable's 25–33 (18–21). Opus riders stand because the hip is held by a force with no reaction (removing that one
  line: 31–37 falls); its walkers fall (walk speed 0: 0–1 falls). Recovery blocked by its "column above" get-up check.
- Built 15 scene pages + clips from the models' own code, and a 22-slide deck with Gemini-drafted copy (40 logged corrections).
  Full log in that folder's SESSION_LOG_20261109.md and README.md. The folder is not a git repo.
