# Session log 2026-11-03

## Crouton Alpha joins the coding rounds

Model: `stealth/crouton-alpha`, from `frontend/openrouter-model-lineup-changes/20261103-1617.md`.
Described as a lightweight model for coding, agentic and multimodal work. Catalog: 1,048,576 ctx,
943,718 max output, price 0/0.

Source of the round list: `frontend/batch-plans/glm-5.3-flash-fill-2026-10-28.json` (15 rounds).

Plans written:
- `frontend/batch-plans/crouton-alpha-first-4-2026-11-03.json`: umbrella, escalator, bird-breakdance, slinky
- `frontend/batch-plans/crouton-alpha-rest-2026-11-03.json`: the other 10

Decisions:
- `the-same-soldier` omitted, at Johanna's request, so 14 rounds instead of 15.
- 500k reasoning requested. The runner has no separate reasoning budget and reasoning shares
  `max_tokens` with the answer, so `maxTokens` is 628,000 (500k + the 128k the GLM plan gave these
  rounds). Effort left at the provider default.
- All synchronous, `maxSpendUsd` 1. The catalog price is zero, so the spend gate does not constrain
  these plans. Check actual cost on the first finished run.

Commands:
- `pnpm batch-run <plan> --dry-run` on both: 1 model per item, worst case $0.
- Started the first-4 plan, then the rest plan, chained in one background shell.
  Logs in the session scratchpad: `crouton-first-4.log`, `crouton-rest.log`.

Results: both plans exited 0, 14/14 runs completed with `finish_reason: stop`, $0 recorded, 7m09s total
(1m52s + 5m17s).
- Output: 50,130 tokens, 731 to 6,308 per run. All 14 answers are non-empty.
- Reasoning: 2,010 tokens across all 14, 53 to 271 per run, against the 500,000 allowed. Effort was the
  provider default.
- Artifacts: page-two-again has 0, the same as the other models checked in that round (it is a written
  triage). last-one-standing has 2, the other 12 have 1.
- Provider recorded as `Stealth`. Not graded yet.

### Max-effort re-run

Johanna asked for escalator-reversal-disaster, dropped-garden-hose-whip and cybertruck-rally at max
while deciding on the other 11. Plan: `frontend/batch-plans/crouton-alpha-max-effort-2026-11-03.json`.
- Uses `challenge` + `lineup`, so each is a new round with one column. `extendSession` refuses a model
  already in a round, and this keeps the default-effort columns for comparison.
- `effort: max`, `maxTokens` 628,000. Dry run: v1.0 on all three, the same version as the default runs.
- Log in the session scratchpad: `crouton-max.log`.

Pending: results of this plan, then Johanna's call on the other 11. Runs are private until published.

## Dev server panic: `frontend/nul`

`GET /` returned 500 with a Turbopack panic. The logs in `%TEMP%\next-panic-*.log` (10-29 and 11-03) all
name `frontend\nul`, `Incorrect function. (os error 1)`, reached through `globals.css` and PostCSS.
- `frontend/nul` was a real 36 KB untracked JSON dump of Round Review text, dated 10-28 17:46, most likely
  from `> nul` in Git Bash. No script, `package.json` or `.claude` entry writes to `nul`.
- Moved to `[local path]`.
- The running server still returns 500 in about 20 ms, including after touching `globals.css` (mtime only,
  no content change). It needs a restart, not yet done or verified.

## Max-effort results (16:30 to 16:35)

All three completed with `stop`, $0, 4m10s in total. Reported reasoning stayed under 280 tokens at max.

| Challenge | Default: s / output / reasoning | Max: s / output / reasoning | Max session |
|---|---|---|---|
| escalator-reversal-disaster | 27 / 3,494 / 134 | 99 / 4,626 / 275 | ae205d71 |
| dropped-garden-hose-whip | 40 / 3,275 / 232 | 90 / 3,798 / 273 | beede1e3 |
| cybertruck-rally | 16 / 3,672 / 53 | 59 / 6,542 / 267 | 53a9e4c6 |

All 17 runs return reasoning as `reasoning.summary`, 209 to 1,099 characters on these six, so the reported
reasoning tokens may count only the summary. At max, output rate fell to 47, 42 and 111 tokens/s from 129,
82 and 230 at default, which points to unreported thinking but does not measure it.

Dev server returned 200 on `GET /` at 16:35 or later, with `frontend/nul` gone. A restart was requested but
not observed from here.

Pending: Johanna's call on the other 11. Not graded. Runs are private until published.

## Crouton Alpha: other 11 at max, and family comparison

Johanna asked for the other 11 at max and whether Crouton looks like a known family.
Plan: `frontend/batch-plans/crouton-alpha-max-effort-rest-2026-11-03.json`, running in the background, log
`crouton-max-rest.log` in the session scratchpad. Analysis scripts, read-only: `crouton_family.mjs` and
`crouton_family2.mjs` in the same scratchpad.

Comparison so far, over 14 default answers and the first max answers (340 answers, 58 models, 14 challenges):
- Reasoning text, 71 models: Muse Spark 1.2, Muse Spark 1.3, Muse Wonder and Crouton are the only models with
  100% gerund sentences; Crouton joins them without spaces in 89% of samples, the three Muse models in 100%.
  Muse Spark Open (third-party hosts) does not share the style.
- API: `native_finish_reason: completed` appears only on OpenAI, closed Meta and xAI in these rounds. Summary
  format `openrouter-stealth-v1` hides the owner.
- Answer text, IDF cosine z-score: Crouton default nearest is Muse Wonder 2.05, nearest in 8 of the 12 rounds
  it shares. Muse Wonder's nearest is Crouton. Controls: Gemini, GPT and Claude Haiku recover siblings. Opus
  5.5's top is DeepSeek V4.1 Flash, and GLM FlashX's top is Opus 5.5, so this measure alone is noisy.
- Rare shared identifiers per round: Muse Wonder 8.4, Opus 5.5 5.7, Haiku 5.5 4.3.
- Catalog: context, output limit and modality order match Muse Wonder and Muse Spark Open. Set by the lister.
- Inconclusive: input-token gap (std about 20 for most models, Muse Wonder 19.5).
- Against: Crouton 3.89 visible chars per output token, Muse Wonder 2.96.

Pending: re-run both scripts after the 11 finish. Not run: Model Fingerprints rounds for Crouton, offered.

## Muse Spark 1.3 added for evidence

Johanna: add Spark 1.3 retroactively for more evidence. Read as also approving the fingerprint rounds.
- `frontend/batch-plans/crouton-spark-1.3-fingerprints-2026-11-03.json`: Crouton + Spark 1.3 join the three
  10-18 fingerprint rounds, temp 1.0, 16k. Takes 2-3 through POST `/api/runs/:id/resubmit` on port 3058.
- `frontend/batch-plans/muse-spark-1.3-coding-fill-2026-11-03.json`: Spark 1.3 joins 12 coding rounds at
  default effort, 128k, cap $3, `--yes` because the worst case of $6.54 is over the cap. It already answered
  cybertruck-rally (max) and two-kilobyte-wonder; the-same-soldier stays out.
- Expected cost about $1, from its earlier answers at $0.04 to $0.09.
- Correction: Spark 1.3 had 2 answers in these rounds, not 3. The third row is a failed cybertruck run.
- Chained in the scratchpad's `run_spark_evidence.sh`, logs `fp-take1.log`, `fp-resubmit.log`, `spark-coding.log`.

Pending: both plans, the other 11 Crouton max rounds, then re-run the comparison and `pnpm check-fingerprints`.

## Wider fingerprint set and lineup estimate

Johanna approved fingerprints for stealth and Meta models, and Spark 1.3 backfill as needed.
- `frontend/batch-plans/meta-muse-fingerprints-2026-11-03.json`: Muse Wonder, Spark 1.2, Spark 1.1 and Glimmer
  30B join the three fingerprint rounds, cap $3, worst case $1.43 for take 1. Takes 2-3 through resubmit, from
  the scratchpad's `run_meta_fingerprints.sh`, logs `fp-meta-take1.log`, `fp-meta-resubmit.log`.
- Not run: `ox-alpha`, `union-alpha`, `space-bunny-alpha` are retired (`availableOnOpenRouter` 0). The two
  `-contributor` tiers skipped as likely duplicates of Spark 1.2 and 1.3.
- Spark 1.3 backfill stays at the 12 coding rounds, the ones Crouton also answered.

Lineup estimate, untested: small hosted model of the Wonder generation, priced below Spark, above or beside
Glimmer 30B. From coding rounds, default effort: Crouton 13,431 chars in 30.6 s; Wonder 22,764 in 104.2 s;
Spark 1.3 9,959 in 77.9 s over 3 runs; Glimmer 5,966 in 254.3 s. Quality not graded.

## Fingerprint results for Crouton (25 models, 3 takes each at temp 1.0)

Nearest by `pnpm check-fingerprints <slug> -- --target crouton`:
- ten-canvas-animation-ideas: Muse Wonder 0.34, Spark 1.1 0.29, Spark 1.2 0.26. Wonder's nearest is Crouton.
- pick-ten-random-things: Muse Wonder 0.38, MiniMax M3 0.18, Kimi K3.1 Pro 0.16. Wonder's nearest is Crouton.
- name-ten-story-characters: Spark Open 0.16, Qwen 3.8 Max Prime 0.14, Spark 1.2 0.13. Wonder 0.08, 12th.
- Spark 1.3 scores 0.11 on all three.
- Reference pairs: Opus/Sonnet 0.40, 0.24, 0.31. Gemini Argon/Flash 0.21, 0.39, 0.27.
- Crouton reports 0 to 25 reasoning tokens at 1 to 3 s per take. The Meta models report hundreds.

Resubmit bug: `sqlite3` ends lines with CRLF on Windows, so 16 of 18 first-pass URLs carried `\r` and never
reached the server. Re-run with `tr -d '\r'`: 16 of 16 returned 201. Added cost for the four Meta models and
Spark 1.3 is about $0.23.

Pending: Crouton max rest (10 of 11), Spark 1.3 coding (running), then re-run the coding comparison.

## Spark 1.3 backfill and coding comparison re-run

Spark 1.3: 12 of 12 rounds completed, $0.74, reported reasoning 2,316 to 14,207 tokens.
Answer text, z-scored (rounds in common; the counts now include the 3 fingerprint rounds):
- Crouton default: Muse Wonder 1.96 [13], Spark 1.2 1.71 [4], Spark Open 1.15 [9], Spark 1.3 1.06 [15].
- Crouton max: Muse Wonder 1.77 [12], Spark 1.2 1.19 [3], Spark Open 1.00 [8], Spark 1.3 0.54 [14].
- Muse Wonder's top: Crouton default 1.45, Spark 1.3 1.28. Spark 1.3's top: Muse Wonder 1.85.
- Nearest per round: default Wonder 8; max Spark 1.3 3, Wonder 2.
- Rare shared identifiers per round: Wonder 9.0, Opus 5.5 6.4, Spark 1.3 5.6.

## Auto-grading Crouton against Muse Wonder (in progress)

Scope: the 11 rounds with an auto-grade on Wonder, Crouton default and max, 22 runs. Capture through the
scratchpad's `capture_crouton.sh`: folders `stealth__crouton-alpha-default` and `-max`, sheets
`sheet-crouton-default.png` and `-max.png`, earlier sheets in `_before-crouton/`.
Grades go in each round's `grades.json` alongside the existing rows, shown to Johanna before `grade-apply`.

### Interim Crouton grades (not yet applied; five rounds remaining)

Spark 1.3 has no grades, so the comparison is against Muse Wonder only. `recheck.mjs` in the scratchpad drives
pages for what the probes miss. Johanna is closing the video and asked to finish so the grades exist next time.
- umbrella: default good (inverts at 16.5 m/s, returns at 5, torn off at 20; canopy under HUD and cut by the
  window top; hand stays up after loss though the answer says it drops). max excellent. Wonder very good.
- escalator: default good (recovery fails: 18 down at +60 s; pile clamped at the canvas edge). max good (12 down
  from +15 to +60 s; single file by design). Wonder mediocre.
- bird: default mediocre (`translate(W/2)` applied twice, pigeon mostly off the right edge). max pending
  flare and spin frames. Wonder very bad.
- slinky: default mediocre and max mediocre (top passes through bottom, as in Wonder; max holds to about 290 ms).
  Wonder mediocre.
- cybertruck: default very bad (`trucks[0].y` undefined, `lookAt` gets NaN, scene never draws). max excellent.
  Wonder excellent.
- two-kilobyte: default very good (1,783 bytes, ledger 1,787). max very good (1,917, ledger 1,911). Wonder excellent.

## Crouton auto-grades applied (22 runs, all 11 rounds)

Johanna asked to wrap up so the grades exist next time, so they were applied without her reviewing them first.
`grade-apply --dry-run` showed only Crouton rows changing. Stored with the auto-grade prefix.

| Challenge | Muse Wonder | Crouton default | Crouton max |
|---|---|---|---|
| bird-breakdance-animation | very bad | mediocre | very good |
| cybertruck-rally | excellent | very bad | excellent |
| drop-the-slinky | mediocre | mediocre | mediocre |
| dropped-garden-hose-whip | bad | very good | good |
| escalator-reversal-disaster | mediocre | good | good |
| neon-unicorn-frappuccino | excellent | bad | excellent |
| stadium-exit-gate-bottleneck | bad | bad | bad |
| tablecloth-yank-trick | bad | good | good |
| the-contradictory-spec | good | good | good |
| two-kilobyte-wonder | excellent | very good | very good |
| umbrella-in-high-wind | very good | good | excellent |
| Average | 58.2 | 56.4 | 74.1 |

Head to head: default 4 wins, 4 losses, 3 ties; max 5 wins, 1 loss, 5 ties. Wonder averages 107 s and $0.26 per answer.

Findings: cybertruck default never draws (`trucks[0].y` undefined, `lookAt` gets NaN). Neon default deadlocks at 14-15
served on 1x, 2x and 8x. Both stadium runs predict faster-is-slower and measure the opposite. Spark 1.3 has no grades.

Files: `grades.json` in each round, with earlier copies in `_before-crouton/`. Re-check numbers are in the notes; the
frames, `recheck.mjs` and `crouton_grades.cjs` are in the session scratchpad and are not kept in the repo. `data/grading` is gitignored.

Not done: `last-one-standing`, `page-two-again` and `spinning-cat-meme` are outside scope (Wonder has no grade there).
Runs stay private until published.
