# Session log 2026-11-04

## Tencent Hy4 batch plans

Johanna asked whether `tencent/hy4` is brand new or only new on OpenRouter, and for batch plans and runs in
the shape of the 11-03 Crouton Alpha plans if it merits a video.

Inputs:
- Changelog entry: `frontend/openrouter-model-lineup-changes/20261104-0609.md`.
- Crouton plans used as the template: `frontend/batch-plans/crouton-alpha-first-4-2026-11-03.json`,
  `crouton-alpha-rest-2026-11-03.json`, `crouton-alpha-max-effort-2026-11-03.json`,
  `crouton-alpha-max-effort-rest-2026-11-03.json`, `crouton-spark-1.3-fingerprints-2026-11-03.json`.

Findings so far:
- OpenRouter `created` is 2026-11-04 04:20 UTC. Tencent's official release is dated the same day, in Chinese
  press. `tencent/hy4-preview` dates from 2026-08-28.
- Catalog: 1,048,576 context, 65,536 max output, text + image in, $0.417 / $1.2505 per M with a 50% `discount`
  flag on the single Tencent endpoint. Hugging Face has only `Hy4-preview` so far; weights reported as coming soon.

Answer to "brand new or just new on OpenRouter": brand new. IT Home dates the official release 11-04; it adds vision and
computer operation and expands pre-training and post-training over the 08-28 preview. Tencent says weights come soon and
states a large gap to top closed models.

Decisions:
- Johanna: run it, judge results, then decide on the video. Effort pinned to `high` on every item, as Johanna asked.
- No max-effort plans. OpenRouter lists `supported_efforts` high, low, none, default high, so `max` would map to `high`
  and record a mislabeled repeat.
- `maxTokens` 65,536, the catalog ceiling (reasoning + answer). Crouton's 628,000 would clamp to it.
- Same 14 coding rounds as Crouton, the-same-soldier omitted. Fingerprints at temp 1.0, 16k, as in earlier plans.

Plans (`frontend/batch-plans/`): `hy4-first-4-2026-11-04.json`, `hy4-rest-2026-11-04.json`, `hy4-fingerprints-2026-11-04.json`.
Dry run: worst case $0.3286, $0.8227, $0.0603 for take 1. Takes 2-3 need `POST /api/runs/:id/resubmit` on port 3058; the
dev server was not running at 06:13.

Preview data for comparison: completed in cybertruck-rally, last-one-standing (scored good), two-kilobyte-wonder, plus
the-same-soldier and the-email-you-dont-want-to-send outside this set. Output 33,831 to 41,243 tokens on coding, 548 to 674 s.

A stray empty `dev.db` at the repo root, made by a `sqlite3` query run from the wrong directory, was deleted. `frontend/dev.db`
was not touched.

## Hy4 fingerprints (26 models, 3 takes each at temp 1.0, effort high)

Take 1 through the plan, takes 2-3 through `POST /api/runs/:id/resubmit` with `{temperature: 1.0, maxTokens: 16000, count: 2}`;
all three returned 201. The route reuses the run's recorded effort. 9 of 9 takes `stop`, 775 to 4,922 output tokens, about $0.02.
Dev server started for this and stopped afterward.

Nearest by `pnpm check-fingerprints <slug> -- --target hy4`:
- ten-canvas-animation-ideas: Kimi K3.1 Pro 0.26 (mutual nearest), Muse Wonder 0.16, Spark Open 0.15.
- name-ten-story-characters: Particle-1 0.15, DeepSeek V4.1 Flash 1017 0.12, GPT-6 Luna 0.10.
- pick-ten-random-things: Sonnet 5.5 0.19, Pareto 26.10 0.11, Mistral Large 4 0.10.

Reference pairs from the same output: Opus/Sonnet 0.40, 0.24, 0.31; Gemini Argon/Flash 0.20, 0.40, 0.27. The checker says
nothing about lineage.

Pending: 14 coding rounds, chained in the background from 06:15. Logs `hy4-first-4.log`, `hy4-rest.log` in the session scratchpad.

## Hy4 coding results: 0 answers in 6 rounds, chain stopped

Johanna asked for status and an evaluation at about 06:58. All six finished rounds were `finish_reason: length`, native `length`, 65,536
output tokens, all 65,536 reported as reasoning, 0 response characters. Run status reads `completed`, and batch-run printed a check mark.

| Challenge | Answer chars | Reasoning chars | Last new text in reasoning | s | Cost |
|---|---|---|---|---|---|
| umbrella-in-high-wind | 0 | 234,425 | 5% | 400 | $0.0821 |
| escalator-reversal-disaster | 0 | 302,276 | 2% | 380 | $0.0821 |
| bird-breakdance-animation | 0 | 240,469 | 6% | 400 | $0.0821 |
| drop-the-slinky | 0 | 326,079 | 18% | 444 | $0.0823 |
| cybertruck-rally | 0 | 232,914 | 100% | 567 | $0.0823 |
| two-kilobyte-wonder | 0 | 234,119 | 16% | 397 | $0.0822 |

"Last new text" is the point after which every 60-character window had already appeared. Examples: umbrella repeats `Need maybe "wind"
actual can be negative if manual -60 and autoRamp 0.`; slinky ends in `need need need maybe`. Cybertruck has no exact loop and ends in a
line-by-line `Need okay` review of a draft.

Preview, 5 of 5 answered: `stop`, 10,388 to 41,243 tokens, new text to the end of the reasoning. Its plans set no temperature, so both ran at
the batch-run default 0.3 (`scripts/batch-run.ts:739`). Its the-same-soldier run used the provider default effort, listed today as high.
Fingerprints at temp 1.0 and high answered 9 of 9 on short prompts, so temperature 0.3, prompt length and the endpoint are not separated yet.

Stopped: TaskStop ended the shell, but the `hy4-rest` node processes survived. PIDs 7728, 16008 and 31492 were stopped at 07:00 after their
command lines were checked; 0 remain.
- `neon-unicorn-frappuccino` was in flight from 06:59:10. Its row stays `running` until the startup sweep marks it failed after an hour. Any
  partial charge is not in the $0.5169 recorded for Hy4.
- Not run: stadium, tablecloth, hose, contradictory-spec, last-one-standing, page-two-again, spinning-cat-meme.
- The six empty runs count as answered, so `extendSession` refuses Hy4 there. A retest needs new rounds (`challenge` + `lineup`).

Not graded: there are no pages to capture.
Pending: Johanna's call. Proposed: one umbrella run at effort high, temp 1.0, about $0.08, as its own round.

## Hy4 temperature test

Johanna approved one run. Plan: `frontend/batch-plans/hy4-umbrella-temp-1-2026-11-04.json`, umbrella-in-high-wind, effort high, temp 1.0,
65,536, own round, no retries. Log `hy4-temp-1.log` in the session scratchpad.

Result: answered. `stop`, 63,794 output tokens (50,651 reasoning), 36,068 response characters, 726 s, $0.0798. Session c5d6689d, run
cmw22k0ge0000wkunhwmmnmg7. The temp 0.3 run on the same prompt: 0 characters at the ceiling.

Plans for the other 13, at temp 1.0, effort high, own rounds, as described to Johanna before the test:
`frontend/batch-plans/hy4-temp-1-retest-2026-11-04.json` (escalator, bird, slinky, cybertruck, two-kilobyte, neon) and
`hy4-temp-1-rest-2026-11-04.json` (the seven not yet run). Dry run: $0.4933 and $0.5759 worst case, same challenge versions as the
recorded rounds. Run in parallel; logs `hy4-t1-retest.log` and `hy4-t1-rest.log` in the session scratchpad.
Earlier umbrella grading files copied to `frontend/data/grading/umbrella-in-high-wind/_before-hy4/` before capture.

### Umbrella page at temp 1.0: interim grade `good`, not applied

Capture: 34,427 bytes, 61 fps, 0 console errors. Driven further with `umbrella_cycles.mjs` in the session scratchpad; frames in `umbrella-cycles/`
and `umbrella-cycles-0/` beside it (not kept in the repo). Wind held by slider with the rising gust off.
- 1 core, in part: inversion enters under sustained load at about 31 m/s, in either wind direction, and stays through the ease-down to 20. It came back
  once, at slider 0 (0.3 m/s), about 3.6 s after the slider moved. It did not come back in 15 s at slider 3. The inverted target angle is
  0.245 + 0.0188 per m/s against a 0.26 gate, about 0.8 m/s. Each inversion adds about 0.53 frame damage and recovery stops at 0.75, so the second
  inversion held for 15 s at 1.2 m/s until the re-grip button.
- 2 pass: rain vertical at calm, slanted with the wind, reverses with it.
- 3 pass: lean, brace and grip respond, and the grip fails near 50 m/s. Defect: the grip hand and shaft pass over the face at low wind.
- 4 pass: readout tracks slider, rain and pose.
- 5 pass, mostly: the answer names the threshold, arms, feet, rain and magic re-grip. It says "pops back" after calm and omits the 0.8 m/s limit and
  the permanent second inversion.

Graded umbrella field: Opus 5.5 and Crouton max excellent; Sol Pro, Muse Wonder, DeepSeek 1017, Kimi K3.1 Pro and Terra Pro very good; Terra and
Crouton default good. Those answers ran at other settings, and grades are from one non-blind grader.

### First temp 1.0 results (07:33)

| Challenge | Finish | Reasoning tokens | Answer chars | s | New text to the end |
|---|---|---|---|---|---|
| umbrella-in-high-wind | stop | 50,651 | 36,068 | 726 | yes |
| escalator-reversal-disaster | length | 62,598 | 8,019, cut off mid-function | 875 | yes |
| stadium-exit-gate-bottleneck | length | 65,536 | 0, still writing code in reasoning | 857 | yes |

Temp 0.3: 5 of 6 loop. Temp 1.0: 0 of 3 loop, and all three spend 50k or more on reasoning against the 65,536 catalog ceiling, which
`resolveMaxTokens()` enforces. Chains still running. `low` effort untested: Johanna asked for `high` only.

## Dev server error on the Hy4 bird page (about 07:55)

Johanna ran `npm run dev` and saw "Jest worker encountered 2 child process exceptions" on the arena page. Port 3058 was held by the dev server started at 06:17
for the fingerprint takes: TaskStop reported success but left PIDs 2920, 24088, 31720 and 26024 alive (1 GB). No process from Johanna's command was running.
Reproduced with curl: `/` 200, both bird arena URLs 500. Stopped the four verified PIDs and started a fresh `pnpm dev` (background task b5xfbrj51, still running):
bird and umbrella arena pages return 200. Why the old server's workers failed is not established. Batches were unaffected: 6 batch-run processes alive throughout.

Temp 1.0 at 07:58: umbrella stop 36,068 chars; slinky stop 15,151; bird cut off at 14,151; escalator cut off at 8,019; stadium and tablecloth 0 at the ceiling.

## Hy4 temp 1.0: all 14 rounds finished, 4 complete

Stop: umbrella, slinky, hose, page-two-again. Cut off: escalator 8,019, bird 14,151, spinning-cat 37,460 (page blank, script ends mid-function).
No answer: stadium, tablecloth, cybertruck, contradictory-spec, two-kilobyte, last-one-standing, neon. Recorded Hy4 total $1.6058 across 24 runs. The first-pass neon row
(cmw22d5gl) is still `running`; the next batch-run older than an hour marks it failed.

Measured from instrumented copies (`measure_hy4.mjs` in the session scratchpad):
- Slinky: bottom delta 0.00 px through 351 ms, 0.54 at 401, above 1 px at 408, 114 at 501. Predicted onset 240-270 ms. Neighboring coils never cross through 1,000 ms.
- Hose, 8 s sampled from 12 s after load: nozzle lateral range 0.110 m at 35 psi, 0.126 at 45, 0.127 at 60, 0.103 at 80, with 0.0 direction changes per second. Length 4.199-4.200 m of 4.2.
  The answer claims high pressure self-excites into a traveling whip.

Home page request from Johanna, mid-grading: 3 full rows, the rest as tiles at 3, 4 or 6 per row, all rounds with arena runs in the last 12 hours.

## Hy4 grades, proposed and not applied

Field counts are the existing grades in `dev.db`, from other sessions and settings; hand and auto grades are mixed.
- page-two-again: excellent. All three verdicts right, both FEED-441 effects with keyset pagination, `NOT EXISTS` with the rule, Sam's theory refuted, unfiled `total` bug found. Field of 5: best very good.
- drop-the-slinky: very good. Core passes (0.00 px through 351 ms, analytic hanging state, no special-casing, RK4). Other miss: predicted onset 240-270 ms, measured about 400 ms; the report says it cannot run the page. Field of 17: 7 excellent.
- umbrella-in-high-wind: good. Core passes in part, as logged above. Field of 9: 2 excellent, 5 very good, 2 good.
- dropped-garden-hose-whip: bad. Core misses: no whipping at any pressure. The answer claims a traveling whip, so the page contradicts it. Discloses the Hopf term, noise and speed cap. Length within 0.03%. Field of 8: Muse Wonder also bad, no lower grade.
Not gradable: 3 cut off (escalator, bird, spinning-cat), 7 no answer. To apply: write `grades.json` rows, `pnpm grade-apply <slug> --dry-run`, then apply. Earlier files are in each round's `_before-hy4/`.

## Home page: tiles for Recent Arena Lineups

`loadRecentArenaLineups` gained `withinHours`; `RecentArenaLineups` gained `tilesForHours`. Home shows 3 full rows, then every other round from the last 12 hours as tiles, with at least 12 in total.
Benchmark and model pages are unchanged. Tile: title, benchmark, counts, newest column's badge with +N, short time; thumbnail only where the round has an input image.
Verified on the dev server: `tsc` and eslint clean on the changed files. 24 sessions in `dev.db` since the cutoff, 3 rows + 21 tiles rendered. Per row: 6 at 1400 px, 4 at 1100, 3 at 800, 2 at 500. No tile overflows.
Existing, not touched: the nav header overflows the page at 800 and 500 px wide (`SPAN` date at right=871).

## Dev server after the low-memory stop

The harness stopped the background shell for the dev server (task `b5xfbrj51`) because the system was low on memory. It did not restart it. The child processes survived: PIDs 21880, 15760 and 11740, with 15760 listening on port 3058, and the home page returned 200. Free RAM at that check: 6.7 GB of 63.9 GB. Stop those PIDs before starting another `next dev`.

## Ripple-65B-Preview (added to the catalog at 14:59)

Johanna asked whether `ricursiveai/ripple-65b-preview` is worth exploring, possibly alongside Hy4, and for a batch plan and kickoff with plenty of reasoning allowance if so.

Inputs: `frontend/openrouter-model-lineup-changes/20261104-1459.md`; live record from `/api/v1/models/ricursiveai/ripple-65b-preview/endpoints`; card at `huggingface.co/ricursiveAI/Ripple-65B-Preview`. The OpenRouter key is in `frontend/.env`; dotenv does not resolve from a scratchpad script.

- Maker: Ricursive Intelligence, the Palo Alto chip-design startup of the AlphaChip authors. Weights are Apache 2.0, ungated, pretrained from scratch: 65B dense, 80 layers, 12T tokens, reported $32M.
- Vendor-reported, no third-party reproduction found: Terminal-Bench 2.1 80.5 (Beam 501B 80.1, Spark Open 816B 76.4), SWE-bench Verified 76.5. Lower on its own card's siblings: MCP Atlas 71.67 vs Spark 89.2, SciCode 39.4 vs Spark 58.5.
- Hosted: GMICloud only, BF16, $0.20/$0.60 per M, 16,384 context, 14,745 max output. The card claims up to 1M context. `supported_parameters` has no `reasoning` or `include_reasoning`, and the card documents no thinking mode. Text input only.
- Health at 15:xx: `status` -5, uptime 4% over 30 min and 31% over 1 day. Probes: 3 of 3 returned `provider_overloaded` (503) inside an HTTP 200 after about 120 s. Script: `ripple_probe.cjs` in the session scratchpad.

Plans (`frontend/batch-plans/`): `ripple-65b-first-4-2026-11-04.json`, `ripple-65b-rest-2026-11-04.json`, `ripple-65b-fingerprints-2026-11-04.json`. Dry run: $0.0358, $0.0895, $0.0267 worst case for take 1, $0.152 in total.

Decisions:
- Same 14 coding rounds as Crouton and Hy4, joined through `extendSession`, so Ripple sits beside the field. Temp stays at the 0.3 default, as recorded.
- `maxTokens` 14,745, the most the endpoint allows, against the plenty of reasoning Johanna asked for. page-two-again gets 14,000 because its 6,432-character prompt may not fit beside 14,745 in 16,384.
- No effort field: the endpoint lists no reasoning parameter, and `resolveReasoningEffort` sends none for such a model.
- `retries` 2: failed attempts bill nothing and do not block a later join.
- Hy4 not run again. Johanna's standing instruction is `high` only, and more rounds at high need her call.

Watcher: `ripple_watch.cjs` in the session scratchpad, background task b3uepz6l4, a 400-token probe every 4 minutes for up to 90 minutes. First-4 starts when it answers; check `length(Turn.response)` and finish reason before the rest.

Endpoint answered at 15:12 EST on the watcher's first attempt: `stop`, 52 prompt and 52 completion tokens, 0 reasoning, correct on the bat-and-ball question, 113 s. First-4 started right after as background task bszkqifbj, log `ripple-first-4.log` in the session scratchpad.

Pending: first-4 result and answer-length check, rest, fingerprints and takes 2-3.

## Hy4 at low effort

Johanna approved `low` for the 10 rounds not finished at high: 3 cut off (escalator, bird, spinning-cat), 7 no answer (stadium, tablecloth, cybertruck, contradictory-spec, two-kilobyte, last-one-standing, neon). This is an exception to their earlier high-only instruction for Hy4.
Plans: `frontend/batch-plans/hy4-low-effort-first-2026-11-04.json` (escalator) and `hy4-low-effort-rest-2026-11-04.json` (other nine). Temp 1.0, 65,536, own rounds through `challenge` + `lineup`. Log `hy4-low-first.log` in the session scratchpad.
Escalator at low: `stop`, 28,841 characters, 57,340 output tokens (47,277 reasoning), 699 s, $0.0717, session d4a6fe85. At high and temp 1.0 it was cut off at 8,019 characters with 62,598 reasoning tokens. Other nine started, log `hy4-low-rest.log` in the scratchpad.

## Ripple first results: 0 characters on 3 of 3, rest held

| Challenge | Finish | Prompt tokens | Output tokens | Total | Answer chars | Reasoning chars | s | Cost |
|---|---|---|---|---|---|---|---|---|
| umbrella-in-high-wind | length | 371 | 14,341 | 14,712 | 0 | 0 | 377 | $0.00868 |
| escalator-reversal-disaster | length | 416 | 14,286 | 14,702 | 0 | 0 | 303 | $0.00865 |
| bird-breakdance-animation | length | 297 | 14,427 | 14,724 | 0 | 0 | 261 | $0.00872 |

Slinky: 503 on the first two attempts. The rest and fingerprint plans are held. The totals sit 21 to 43 below 14,745, so that number may cap prompt plus output. Reported reasoning is 0, so billed tokens are unaccounted for in the stored response.
Direct streaming test of the umbrella prompt with default, `reasoning.enabled` true and false: `ripple_stream.cjs` in the scratchpad, output `ripple-stream-*.json`, at most $0.03.
The three empty runs count as answered, so `extendSession` will refuse Ripple in those rounds.

Streaming test: default, `reasoning.enabled` true and false each billed 14,324 completion tokens, 0 reasoning, 0 text; first byte at 345 to 365 s; only `role` and an empty `content` in the deltas. The reasoning field had no effect.
`ripple_diag.cjs`: ten-canvas prompt at temp 1.0 `stop`, 228 tokens, 874 chars of valid JSON, 91 s. Umbrella at temp 1.0: `length`, 14,324, 0 chars, 386 s. Umbrella on raw `/completions`: `length`, 14,000, 0 chars, 335 s.
`ripple_truncate.cjs`: counting to 500 capped at 60: `length`, 0 chars; uncapped: `stop`, 2,361 tokens, 1,892 chars; ball page: `stop`, 678 tokens, 1,992 chars; umbrella capped at 1,000: `length`, 0 chars.
`ripple_truncate2.cjs`: ball capped at 600: `length`, 1,738 chars. Count capped at 2,200: `length`, 1,645 chars. Count at 2,300: `stop`, 1,197 tokens, 1,892 chars. Count repeat: `stop`, 2,456 tokens, 1,892 chars. Ball repeat: `stop`, 536 tokens, 1,623 chars.
Reading: the host keeps truncated text, which retracts the "host discards it" idea told to Johanna earlier. One visible count answer bills 1,197 to 2,456 tokens with 0 reasoning reported, so some billed output is not returned. Hidden thinking that does not end within the ceiling fits umbrella, not directly observed. No setting tested changes it.

Fingerprints: 3 of 3 `stop`, 52 to 219 tokens, 1 to 5 s, $0.000338 total. Runs cmw2laoc60000ngunw5spegl3, cmw2lasvs0002ngun5t6k08v3, cmw2lauuo0004ngunwd3ke25n.
Takes 2-3: POST resubmit returned 500, "Jest worker encountered 2 child process exceptions", no rows created. Home page and `/api/runs` still 200.
Port 3058 is held by PID 15760 from 07:58, with 32520, 21880 and 11740 in its tree, the server orphaned by the low-memory stop. Second time today this error came from a dev server whose launching shell was stopped. Stopping them was refused by the permission classifier, so they are still running and the fresh `pnpm dev` could not take the port. Takes 2-3 wait on that.
Coding rest held: `ripple-65b-rest-2026-11-04.json`, about $0.09 and 5 min per round, likely empty, each empty run blocks a later join.

## Composite challenges for small models

Johanna proposed fixed composite challenges per topic with auto-grading and part-by-part submission, to rank home-lab open-weight models. Memory note: `small_model_composite_challenges.md`. Catalog: 183 live models carry a Hugging Face id, 74 of them at $0.60/M output or less, a count that includes some non-text and guard models. Existing fits: `chainMode` sampler, `Turn.rawScore`, `judgeNotes`, `check-*.ts`, `grade-capture`. Johanna approved the Python and Tailwind pilot.

Competition, web search only, no channel names or view counts available: one-off YouTube head-to-heads, Reddit test posts, blog guides, BenchLM (method not stated on the page), a Hugging Face low-bit leaderboard. No repeatable per-question scoreboard found. Hidden-upload setting confirmed; no data on search effect. Suggested 3 or 4 test videos before 20. DB: 331 MB, about 3.5 KB per short answer, so no split.

Built:
- `src/lib/composite.ts`, `executeCompositeRun` in `runExecution.ts`: `chainMode: composite`, questions split on `===PART===` from the opening prompt, one Turn per question and take, fresh context, 4 at a time, 3 attempts per question. Turn number = part × takes + take + 1, so a provider failure leaves a gap. No schema change.
- Guards: no streaming, no Batch API, no refine. `batch-run` estimate now multiplies by calls per run.
- `scripts/check-composite.ts` with `scripts/composite/`: Python in Docker (`python:3.13-slim`, no network, no mounts, read-only, non-root, 256 MB, 1 CPU, 64 PIDs), Tailwind compiled with the v4 compiler and measured in headless Chrome. `Turn.rawScore` per answer, `Run.finalScore` percent. Provider failures left out of the score; empty answers count as wrong.
- `challenge-defs/small-models.json`, `prompts/{python,tailwind}-quick-ten.md`, keys in `assets/composite/`. Benchmark `small-models`. 10 questions × 3 takes, 8,000 tokens per answer, temp 0.7, private.

Verified: `--self-test` holds on both keys, every reference and alternate passes and every wrong answer fails. `scripts/composite/sandbox-check.ts`: 9 of 9 attacks held. `tsc` clean on changed files.
Gemini 3.8 Flash wording pass, $0.041 total. Reverted two edits: "sorted by start time" (integers) and "In dark mode" (restored "With the system", because the check uses system preference).
Docker Desktop was started for this.

Shakedown failed first with no spend: the background shell did not reach `frontend`, and its `sqlite3` left a 0-byte `dev.db` at the repo root, now removed. Background commands now use `cd "S:/..." || exit 1`.
Grader bug found by reading gemma-3-4b's answers: a doubled opening fence read as an empty answer. Fixed in `extract.ts`; 0 empty on regrade. Tailwind grading went from over 200 s to 31 s by waiting only for hover and dark checks.

Results, 180 + 360 answers, stored with `--write`, $0.67 ($0.33 of it the Gemini reference, $0.26 qwen3.8-27b):

| Model | Mean | Python | Tailwind | Cut off (Python) | Python avg tokens |
|---|---|---|---|---|---|
| gemini-3.8-flash (reference) | 100.0 | 100.0 | 100.0 | 0 | 1,452 |
| gemma-4-26b-a4b-it | 98.3 | 96.7 | 100.0 | 0 | 220 |
| gpt-oss-20b | 96.7 | 96.7 | 96.7 | 0 | 673 |
| qwen3.8-27b | 76.7 | 56.7 | 96.7 | 13 | 3,851 |
| qwen3-14b | 73.3 | 66.7 | 80.0 | 2 | 1,748 |
| qwen3.5-9b | 68.3 | 60.0 | 76.7 | 5 | 3,006 |
| ministral-8b-2512 | 68.3 | 50.0 | 86.7 | 0 | 136 |
| ministral-3b-2512 | 41.7 | 36.7 | 46.7 | 0 | 138 |
| gemma-3-4b-it | 23.4 | 46.7 | 0.0 | 0 | 126 |

Spot-read failures are real: qwen3-14b `max-w-7xl` for 1200px and `mr-[-3]`, broken add_months and flatten; gemma-3-4b wrong sizes.

Host is a hidden variable: unpinned routing sent one model's answers to as many as 7 hosts. qwen3.8-27b Python: Darkbloom 2 of 8 with 6 empty, Tenstorrent 3 of 9 with 6 empty, Wafer + ModelRun + DekaLLM 9 of 9 at 313 to 769 tokens. qwen3.5-9b averages 49 tokens on PrimeIntellect and about 3,300 on Together and DeepInfra. qwen3-14b: DeepInfra 116 tokens, 0 of 3 on Python, NextBit 1,929. Host quantization runs fp4 to bf16. Questions are not balanced across hosts, so these splits are suggestive. Scoreboard column changed from last host to all hosts.

Verified: `/benchmarks/small-models` and `/scoreboard` return 200; screenshots at 1400 and 500 px, tables scroll inside their frames. The page itself overflows at 500 px because of the existing nav header.

Ripple fingerprints: pick-ten and ten-canvas have 3 takes; name-ten has 1, its resubmit returned a provider 500. Nearest: ten-canvas Muse Spark 1.3 0.33; pick-ten MiMo V2.6 Pro 0.17 and Gemini 3.8 Flash 0.16; name-ten nothing above 0.09.

Pending: Johanna's call on the pinned re-run, Hy4 grades (4 proposed, 3 new ungraded), Hy4 video decision, Ripple name-ten takes.

## Hy4 at low effort: all 10 rounds finished, 3 complete

Complete (`stop`): escalator 28,841 chars (47,277 reasoning tokens), the-contradictory-spec 38,286 (28,826), two-kilobyte-wonder 2,758 (44,746). Cut off at 65,536: bird 13,796 chars, stadium 22,683, last-one-standing 2,522, neon 32,571. No answer at 65,536: spinning-cat, tablecloth, cybertruck. $0.75 in total. Spinning-cat's first attempt failed on a truncated JSON reply and the retry ran.
Across both efforts, 7 of the 14 coding rounds have a complete answer: umbrella, slinky, hose, page-two-again at high; escalator, contradictory-spec, two-kilobyte at low. The three new ones are not graded.

## Model watch: comeback alerts

Johanna reported two "models back on OpenRouter" alerts in a week and suspected short outages. `model-watch/logs/watch.log` shows two events at 32 models, not 60: 2026-10-31 23:58 UTC and 2026-11-04 18:43 UTC. Same 32 ids both times, 31 `:batch` variants plus `openai/gpt-5.2-chat`. Each was present for one check; feed size 503 before and after. Of those ids, 28 base models were in the feed the whole time, so it was not an outage. The same ids were in the watcher's URL at about 20:35 UTC (536 generative, with and without the key) and gone by 20:40 (504). Cause on OpenRouter's side not established.

Change in `check-new-models.mjs`, `config.json`, README: under 2 h absent returns silently (`returningMinAbsenceHours`); a comeback waits 4 further checks, one hour, before notifying (`returningConfirmChecks`); over 6 gives a count by variant (`returningMaxListed`). New-model and provider-up alerts stay immediate. An absence rule alone would have sent both alerts, since the ids had been absent for days.
Test: sandboxed run of the real script with a fake clock and feed, 12 scenarios pass (`mw-test/run.mjs` in the scratchpad, not in the repo). Dry run on the live state: 504 in the feed, no alert.

## Pending

- Johanna's OK on the four Hy4 grades. Not applied. page-two-again has no capture folder, so how to apply it and its runId are still to look up.
- Johanna's video decision.
- Memory note `hy4_reasoning_loops.md` has the final tally and proposed grades.

## Small models: host pinning, entrants, token limit 32,000

Johanna asked for host pinning, separate rows per quantization and thinking setting, and high token limits on cheap models. Commit 0f6023a: `pnpm composite-run <plan>`, pinned with `provider.order` and `allow_fallbacks: false`, one scoreboard row per model + host + thinking. Quantization is read live from `/models/{id}/endpoints` when the plan starts. Limit raised from 8,000 to 32,000. Earlier mixed-host runs stay in the DB, hidden behind `?mixed=1`.

Plan `batch-plans/small-models-pinned-2026-11-04.json`, 16 entrants on 2 topics, 32 runs. First pass $0.90. No answer came from another host.

Two runs hit the $0.25 cap: `qwen3.8-27b` Python at default thinking on DeepInfra (9 questions unsent) and Tenstorrent (4). `round_half_up` burned 3 × 32,000 tokens at $1.875/M first. Questions go in level order, so the cap skips the hardest and the score covers an easier set. Added `composite-run --fill [--fill-usd]`, which sends only the unanswered questions into the same run and clears the score for `check-composite --new`. Fill cost $0.16 and $0.12, both over the $0.10 setting, because the cap is checked before each question and up to 4 are in flight. Plan total $1.18; those two runs are $0.87 of it ($0.43 each).

Answers passed of 60, Python + Tailwind:

| Entrant | Passed | Mean |
|---|---|---|
| gemma-4-26b akashml fp4 | 29 + 29 | 96.7 |
| gemma-4-26b nextbit bf16 | 28 + 30 | 96.7 |
| gpt-oss-20b deepinfra bf16 | 29 + 28 | 95.0 |
| qwen3.8-27b tenstorrent fp4 | 27 + 30 | 95.0 |
| qwen3.8-27b deepinfra bf16 | 26 + 30 | 93.3 |
| gpt-oss-20b akashml fp4 | 27 + 27 | 90.0 |
| qwen3.8-27b deepinfra bf16 none | 27 + 27 | 90.0 |
| qwen3-14b deepinfra fp8 | 27 + 26 | 88.3 |
| qwen3.5-9b deepinfra bf16 | 23 + 25 | 80.0 |
| qwen3.5-9b deepinfra bf16 high | 21 + 26 | 78.3 |
| qwen3.5-9b darkbloom fp4 | 20 + 26 | 76.7 |
| qwen3-14b nextbit int4 | 22 + 24 | 76.7 |
| qwen3.5-9b deepinfra bf16 none | 23 + 16 | 65.0 |
| ministral-8b mistral | 15 + 23 | 63.4 |
| ministral-3b mistral | 12 + 13 | 41.6 |
| gemma-3-4b deepinfra bf16 | 14 + 0 | 23.4 |

Empty answers: 19 of 960, all thinking with no answer. 18 hit the 32,000 limit, one stopped at 24,768 (Tenstorrent). Darkbloom `qwen3.5-9b` Python has 9 of them (14,049 reasoning tokens per answer, DeepInfra 3,439). Repetition measured from the thinking in `rawResponse`: several `qwen3.5-9b` answers end in loops (second half 573 lines, 9 distinct); `qwen3.8-27b` on `round_half_up` works through float digits and hand-written decimal code, passing 2 of 3 with thinking off and 0 of 6 at default on both hosts.

Each quantization comes with a different host, so no comparison separates the two. Mistral states no quantization ("unknown"). `gemma-3-4b` Tailwind 0 of 30 is real: `w-64` for 240 px and similar.

Scoreboard: Cost column clipped at 1400 px, fixed by narrowing the table to 1180 px; checked by screenshot. Nothing pushed or published; all runs private.

Pending: Ripple on the composites (not run), AWS and Rust topics, test videos.

## Small models: Johanna's answers, AWS and Rust, Ripple

End of the previous chat: `S:\Temp\small-model-benchmark-end-of-previous-chat.md`.

Johanna's answers:
1. qwen3.8-27b: "not that important of a model... set 32,000 or even skip". Decision: skip it on AWS and Rust, because 32,000 at default thinking is the setup that cost $0.87. Its rows leave the Overall table, which requires every topic; the topic tables keep them.
2. Add AWS and Rust.
3. Add Ripple.

Ripple's endpoint changed since the 14:59 catalog read: `gmicloud/bf16` now states 1,048,576 context and 131,072 max output (was 16,384 and 14,745), status 0, uptime 70% over 1 day, $0.20/$0.60 per M. No `reasoning` parameter. The memory note's retest condition ("a host with a larger window") is met; the coding rest stays held until Johanna says.

Plan: `rust-quick-ten` graded in Docker, `aws-quick-ten` graded as JSON by evaluators (IAM, EventBridge, DynamoDB expression). Self-test, sandbox check, anchors first, then the rest. Same session ids for Python and Tailwind so Ripple joins those rounds.

Built: `scripts/composite/gradeRust.ts` (`rust:1.99.1-slim`, rustc 1.99.1, edition 2024, no network, read-only, non-root, 1 GB, 2 CPUs, 128 PIDs, 60 s compile, 15 s tests; /tmp allows exec because the test binary runs from it), `gradeJson.ts`, `awsEval.ts` (IAM evaluator with policy variables and IfExists, EventBridge matcher, DynamoDB expression resolver, CIDR), keys and prompts `rust-quick-ten`, `aws-quick-ten`. Self-test holds on both. `sandbox-check.ts` now covers Rust: 18 of 18 attacks held.
A timed-out Rust test leaves its line unfinished, so the status line landed on it and read as "no result". Fixed with a newline before the status.
Gemini 3.8 Flash wording pass, $0.13 (pilot was $0.04): all edits kept, no hints added. Its two ambiguity notes need no change: `parallel_sum` thread count is not tested, and any 4 valid /22 blocks pass `subnets`.
Plans: `batch-plans/small-models-aws-rust-anchors-2026-11-04.json` (4 anchors, 8 runs, worst case $0.70), `small-models-aws-rust-ripple-2026-11-04.json` (full lineup; per-run cap $0.10, Ripple $0.08, plan ceiling $1.50). Gemini reference skipped to save about $0.33; strong anchors stand in, and misses are read by hand.
Anchors running as background task bzxugpl6a.

Anchors done, $0.04: gemma-3-4b, qwen3-14b deepinfra, gpt-oss-20b deepinfra, gemma-4-26b nextbit. DeepInfra returned 429 for gpt-oss-20b, leaving 25 AWS and 27 Rust questions unanswered; `--fill` to complete.
Misses read against raw answers. Two were grader faults, fixed in 2249def: correct ARNs nested under the `arns` label (unwrapped in `gradeJson`), and a placeholder `Fib` block followed by a corrected one (the last matching block now stands). Regrading Python and Tailwind with the new extraction changed no score, compared against a saved baseline.
Real misses kept: `GLACIER_FLEXIBLE_RETRIEVAL` (the API value is `GLACIER`), `eventName` and `regex` in event patterns, `aws:ExternalId`, `arn:aws:iam::111122223333:*`, `Bool` on MFA, unaliased `status`, /23 from forgetting the 5 reserved addresses.
Anchor scores: AWS 73.3 / 40.0 (5 answered) / 23.3 / 10.0; Rust 73.3 / 66.7 (3 answered) / 46.7 / 26.7.
Full plan launched with `--yes`: dry-run worst case $2.11, ceiling lowered to $1.00 on actual spend.
