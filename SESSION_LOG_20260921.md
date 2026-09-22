# Session log — 2026-09-21

## Task

Three models to consider for the benchmark: `x-ai/grok-4.7` (released today),
`xiaomi/mimo-v2.6-pro` (today), `z-ai/glm-5.3-flash` (rechecking provider
availability). Question on the table: what does adding them to every recent
round cost on OpenRouter?

## Inputs

- `frontend/openrouter-model-lineup-changes/20260921-2044.md` — today's sync,
  6 added / 10 newly expiring / 8 retired.
- `frontend/batch-plans/deepseek-v4.1-flash-2026-09-10.json` — the template for
  "one model joins every live round". 20 items, every session id in it still
  valid (checked below).
- `frontend/batch-plans/stealth-union-alpha-2026-09-16.json` — same shape, 15
  items, drops the medicine and three of the four speed/accuracy rounds.
- `frontend/dev.db` — run history for the token arithmetic.

## Availability, checked against `/api/v1/models/<slug>/endpoints`

| Slug | Endpoints | Note |
| --- | --- | --- |
| `x-ai/grok-4.7` | 4 (xAI) | 99.4% uptime; 500k ctx, 450k max out |
| `xiaomi/mimo-v2.6-pro` | 1 (Xiaomi) | 100% uptime; **131,072 max out** |
| `z-ai/glm-5.3-flash` | 32 | cheapest route $0.075/$0.25, half the catalog row |
| `z-ai/glm-5.3-flashx` | 1 (Z.AI) | released 09-18, 100% uptime |
| `xiaomi/mimo-v2.6-flash` | 1 (Xiaomi) | 100% uptime |

`z-ai/glm-5.3-flash` was not the model that had no providers: it has 28
completed runs in the DB between 08-28 and 09-04 and 32 live endpoints now.
The 09-16 failure was `stealth/union-alpha` (7 of 8 items lost to the gateway's
~300s timeout), and the only slug new enough to have been provider-less
yesterday is `z-ai/glm-5.3-flashx`, which now has one endpoint at 100%.

## Prompt versions

Every one of the 20 sessions in the DeepSeek plan is still on its challenge's
live version — no prompt has moved since 09-10, so the session list carried
over verbatim. Both `the-scroll-test` sessions exist; kept the deeper one
(`37ae75c5…`, 9 models) as the DeepSeek plan did, not the 5-model
`d930461b…` the stealth plan used.

## Cost

Method and full numbers written up in
`20260921_ESTIMATING_COSTS_FOR_BATCH_RUNS.md`. Short version: the 20 rounds
come to 41,440 input and 372,586 output tokens per model, so Grok 4.7 is
**$1.85** typical / **$2.75** if it writes like DeepSeek V4.1 Flash;
MiMo-V2.6-Pro $0.34; GLM 5.3 Flash $0.19 at catalog, about half that at the
route it will actually get. No `x-ai/grok-4.7:batch` row exists, so the 24-hour
discount is not available for Grok.

Calibration came from the two single-model joins already on record:
`x-ai/grok-4.6` wrote 1.04x the field average across 14 of these rounds,
`deepseek/deepseek-v4.1-flash` 1.53x across all 20.

## Plan written (not run)

`frontend/batch-plans/new-models-2026-09-21-grok-4.7-mimo-glm.json`

- 20 items, 52 columns, `maxSpendUsd` 12, `retries` 1.
- `maxTokens` set per round (32k–120k) at roughly twice the round's observed
  average output and above its observed max, rather than the flat 120k the
  earlier plans used. Worst case $14.90 → **$9.23**. Also keeps every item
  under MiMo-V2.6-Pro's 131,072 ceiling, which the old 240,000 items broke.
- First dry-run refused 8 items: GLM 5.3 Flash had already answered
  a-hundred-thousand, labubu-pr-nightmare, its-never-lupus,
  the-worried-patient-reply and all four speed/accuracy rounds. Dropped it from
  those items (label says so) rather than passing `--force`.
- Second dry-run resolves all 20 items cleanly: **worst case ≤ $9.23 for 52
  runs**, expected spend ~$2.2.

## Pending

- Decide whether to run it. `pnpm batch-run batch-plans/new-models-2026-09-21-grok-4.7-mimo-glm.json`
- Open question: whether to add `z-ai/glm-5.3-flashx` ($0.48 typical) as a
  fourth column, and whether `xiaomi/mimo-v2.6-pro-ultraspeed` is worth $3.42
  for what Xiaomi describes as the same quality as the Pro at 10x the price.
- `prism-ml/ternary-bonsai-2-27b` (Qwen3.8-27B derivative, $0.19 typical) is
  not in the plan and is a natural comparison for the Qwen3.8-27B work.
