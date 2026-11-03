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
