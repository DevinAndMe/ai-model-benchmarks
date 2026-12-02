# Estimating costs for batch runs

Written 2026-09-21, while pricing a three-model join (Grok 4.7, MiMo-V2.6-Pro,
GLM 5.3 Flash) across every recent round.

`pnpm batch-run <plan> --dry-run` prints a worst case, and the worst case is
roughly four times what a plan actually spends. This is the method for getting
the other number — what the plan will really cost — out of the runs already in
`dev.db`.

## Why the dry-run number is high

`estimateItem()` prices every column as if the model fills its entire
`maxTokens` allowance. A 120,000-token ceiling on a round where models write
27,000 tokens is priced at 120,000. That is the correct thing for a guardrail to
do: `maxSpendUsd` has to bound what *could* happen, because the one run that
loops for 100k tokens is exactly the run nobody predicted.

It makes the ceiling useless as a budget forecast. Set `maxSpendUsd` from the
dry-run figure, and read the expected spend off the history below.

## The method

A round's output length is a property of the round, not of the model. Across the
20 recent rounds, the spread between rounds is 20x (2,618 tokens on
the-email-you-dont-want-to-send, 50,088 on the-atomic-bandit); the spread between
models on one round is closer to 2x. So: take each round's average output from
the models that already answered it, sum, and price that sum at the new model's
rates.

```sql
-- Average tokens per round, over every completed run in the arena session
-- you are about to extend. Substitute your own session ids.
WITH s(sid) AS (VALUES ('3cffe64d-…'), ('c9f01593-…') /* … */)
SELECT c.slug, COUNT(*) runs,
       ROUND(AVG(r.totalInputTokens))  avgIn,
       ROUND(AVG(r.totalOutputTokens)) avgOut,
       MAX(r.totalOutputTokens)        maxOut
FROM Run r
JOIN Challenge c ON c.id = r.challengeId
JOIN s ON s.sid = r.arenaSessionId
WHERE r.status = 'completed'
GROUP BY r.arenaSessionId
ORDER BY avgOut DESC;
```

For the 20 rounds that were live on 2026-09-21 this totals **41,440 input and
372,586 output tokens** — one model's bill for joining all of them, before
price. Input is under 2% of the cost in every case below and can be ignored
when sizing; it is only large at all because the two vision rounds carry images.

Then multiply by the model's own rates, which are in the catalog:

```sql
SELECT id, pricing FROM OpenRouterModel WHERE id = 'x-ai/grok-4.7';
-- {"prompt":"0.0000016","completion":"0.0000048", …}
```

## Calibration: how close does it land?

Two single-model joins of these same rounds have already run, and they bracket
the estimate:

| Model | Rounds | Output tokens | vs. the field average |
| --- | --- | --- | --- |
| `x-ai/grok-4.6` | 14 | 244,173 | 1.04x |
| `deepseek/deepseek-v4.1-flash` | 20 | 569,010 | 1.53x |

Grok 4.6 wrote what the field writes. DeepSeek V4.1 Flash wrote half again as
much — cheap models with a reasoning trace are the verbose end. Carrying a
**1.5x** figure alongside the plain estimate covers that spread.

## What the 20 rounds cost per model

Typical = the field average. Verbose = 1.5x, the DeepSeek case. Ceiling = what
`--dry-run` would print against a flat 120k allowance.

| Model | $/M in | $/M out | Typical | Verbose | Ceiling |
| --- | --- | --- | --- | --- | --- |
| `x-ai/grok-4.7` | 1.60 | 4.80 | $1.85 | $2.75 | $11.59 |
| `xiaomi/mimo-v2.6-pro-ultraspeed` | 4.35 | 8.70 | $3.42 | $5.04 | $21.06 |
| `z-ai/glm-5.3-flashx` | 0.37 | 1.25 | $0.48 | $0.71 | $3.02 |
| `xiaomi/mimo-v2.6-pro` | 0.435 | 0.87 | $0.34 | $0.50 | $2.11 |
| `prism-ml/ternary-bonsai-2-27b` | 0.075 | 0.50 | $0.19 | $0.28 | $1.20 |
| `z-ai/glm-5.3-flash` | 0.15 | 0.50 | $0.19 | $0.29 | $1.21 |
| `xiaomi/mimo-v2.6-flash` | 0.14 | 0.28 | $0.11 | $0.16 | $0.68 |

A full sweep of the benchmark by one frontier-priced model is a couple of
dollars. The cost of a lineup is set by how many rounds exist, not by the price
of any one model.

## Four things that move the number

**Routing beats the catalog.** The catalog holds one price; a model with many
endpoints is served at whichever one OpenRouter picks. `z-ai/glm-5.3-flash`
lists 32 endpoints, the cheapest at $0.075/$0.25 against a catalog row of
$0.15/$0.50, so its real cost is about half the table above. Check with
`https://openrouter.ai/api/v1/models/<slug>/endpoints` (public, no key).
See also [Batch-run cost ceiling] in memory: the per-item spend guarantee is
not one, in this direction.

**Recorded costs are historical prices.** `Run.totalCostUsd` is what the run
cost on the day it ran, promos included. Re-derive from
`totalInputTokens`/`totalOutputTokens` before comparing models across months.

**The 24-hour endpoint halves the price, when it exists.** `shouldBatch()`
requires a `:batch` row in the catalog *and* an output price over
`batchMinPricePerM`. Only Anthropic, Google and DeepSeek publish `:batch` rows
today. There is no `x-ai/grok-4.7:batch`, so Grok runs synchronously at full
price no matter what the plan sets.

**Prompts above 200k tokens cost double.** Grok 4.7 and Grok 4.6 both carry a
`min_prompt_tokens: 200000` override that doubles both rates. No challenge in
this repo comes near it.

## Sizing `maxTokens`

The ceiling is not free even when the model never reaches it: it is what the
guardrail prices, and on a plan with several models it is what trips
`maxSpendUsd`. Setting it per round, at roughly twice the round's observed
average and above its observed max, took the 2026-09-21 plan's worst case from
$14.90 to $9.23 without putting any column at risk of truncation.

Two floors it must clear:

- The model's own `maxCompletionTokens`. `xiaomi/mimo-v2.6-pro` stops at
  131,072, so the 240,000 that older plans set on the-atomic-bandit and the
  speed/accuracy rounds asks for roughly twice what the model will emit.
- The reasoning trace. Thinking tokens come out of the same allowance before
  the answer does; a budget that only fits the answer returns an empty column.

If a column does come back truncated, `pnpm batch-retry <plan> --run` repairs
just that column, and the plan can carry a higher ceiling on the retry.

## Related

- `docs/design/20260814_BATCH_RUNS.md` — the plan format and the run lifecycle
- `frontend/scripts/batch-run.ts` — `estimateItem()`, line 777
- `frontend/src/lib/openrouterBatch.ts` — `shouldBatch()`, line 143
