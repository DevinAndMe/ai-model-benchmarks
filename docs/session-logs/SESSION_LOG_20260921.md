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

---

# Three new coding challenges

The existing coding set is showing its age on camera, so: three new ones, all
single-page animation briefs, all deliberately short. The house style for this
suite runs 3,000–7,000 characters of spec; these are 1,200–1,800, because the
point of them is what the model chooses when nobody specifies it.

| Slug | Category | Prompt chars | `defaultMaxTokens` |
| --- | --- | --- | --- |
| `bird-breakdance-animation` | craft | 1,232 | 64,000 |
| `escalator-reversal-disaster` | simulation | 1,796 | 64,000 |
| `umbrella-in-high-wind` | simulation | 1,577 | 64,000 |

Titles follow AUTHORING_CHALLENGES §0: three words, saying what the challenge
is. "The Umbrella Challenge" became `umbrella-in-high-wind` for that reason.

What each one is for:

- **Bird breakdance** — no spec to comply with, so it measures taste. Extra
  weight on the controls and on art direction that is not everyone else's,
  which also makes it a convergence probe like the two-kilobyte lighthouse.
- **Escalator reversal** — emergent motion with no physics library. The
  give-away is repeatability: a scripted pile-up plays out the same way twice.
  Recovery is in the brief and is the half most models will drop.
- **Umbrella in high wind** — the audience is the answer key. Rain that keeps
  falling straight down while the canopy is horizontal is a one-second read.

Written to `challenge-defs/prompts/`, entries appended to
`challenge-defs/code-probes.json` (23 → 26), created with
`pnpm create-challenges`, all three v1.0 and private. DB copied to
`[local path]` first.

## Running them

Two plans, cheap pass first, so a prompt that needs fixing gets fixed before
the expensive models see it.

1. `batch-plans/new-coding-2026-09-21-smoke.json` — the three rounds on
   `z-ai/glm-5.3-flashx` and `xiaomi/mimo-v2.6-pro`. `maxTokens` 96,000 so a
   cheap reasoning model has room to think and still answer. Worst case $0.61.
2. `batch-plans/new-coding-2026-09-21-lineup.json` — extends those rounds with
   `x-ai/grok-4.7`, `google/gemini-3.8-flash` and `openai/gpt-5.6-sol`, with
   `batchApi: true`.

Both `:batch` slugs are named in the plan by their base id. `shouldBatch()`
routes them: Gemini 3.8 Flash ($3.75/M out) and GPT-5.6 Sol ($10/M out) clear
the $3 gate and have `:batch` rows, so they go to the 24-hour endpoint at half
price and land via `pnpm batch-poll`. Grok 4.7 has no `:batch` row and runs
synchronously whatever the plan says.

## The cheap pass, and what it found

`pnpm batch-run batch-plans/new-coding-2026-09-21-smoke.json --yes`. It was
killed partway through item 2 by the shell's own timeout, not by anything in
the plan — `--resume` picks it up. Three of six columns landed.

| Round | Model | Result |
| --- | --- | --- |
| bird-breakdance-animation | `xiaomi/mimo-v2.6-pro` | 16,360 out, `stop`, **`content: null`** |
| bird-breakdance-animation | `z-ai/glm-5.3-flashx` | 96,000 out, **`length`**, cut mid-HTML |
| escalator-reversal-disaster | `z-ai/glm-5.3-flashx` | 96,000 out, **`length`**, cut mid-HTML |
| escalator-reversal-disaster | `xiaomi/mimo-v2.6-pro` | killed in flight, marked failed |
| umbrella-in-high-wind | both | never reached |

Neither failure is the prompt's.

**MiMo-V2.6-Pro puts the whole answer in the reasoning channel.** The bird run
finished at `finish_reason: stop` with 96,000 tokens of allowance and only
16,360 used, so nothing was truncated — and `message.content` was `null` while
`message.reasoning` held 43,905 characters containing every section the prompt
asked for, the complete HTML page included. `runExecution` stores
`content ?? ""`, so the column renders empty with the answer readable only
through the thinking panel. A short throwaway prompt to the same model splits
content and reasoning correctly (1,508 chars of content, 130 of reasoning), so
it is specific to the long structured answer. **Dropped from every plan** at
the user's call, including the 20-round join, which is now
`new-models-2026-09-21-grok-4.7-glm.json` (32 columns, was 52).

**GLM 5.3 FlashX spends its entire allowance thinking.** 263,095 and 272,811
characters of reasoning on the two rounds — roughly 70,000 tokens each — then
it starts the answer and runs out. Both columns are cut mid-HTML at exactly
96,000 output tokens, $0.12 apiece, 14m39s and 14m57s on its single Z.AI
endpoint for a model sold at 200 tokens/s. Its ceiling is 131,072, so there is
not enough headroom left to fix this with a bigger budget; it needs a pinned
`effort` rung, which would make its column non-comparable with a round run at
provider default. **Left out of the lineup plan** pending that decision.

The empty MiMo column and the two truncated FlashX columns are still in the
bird and escalator rounds. Left in place rather than deleted — they are the
evidence for both findings — but they are in the rounds the video would use.

## Grok 4.7 on cybertruck-rally

Already there. `cybertruck-rally` has exactly one arena session,
`b4d77d6c-ccbc-42e0-b9ec-dbf69c118e15` (18 models, all completed, last touched
09-16), which is what the 20-round plan already extends. MiMo came out of that
item along with the rest; it now adds `x-ai/grok-4.7` and `z-ai/glm-5.3-flash`.

## Plan 2, written and dry-run

`batch-plans/new-coding-2026-09-21-lineup.json` — `x-ai/grok-4.7`,
`google/gemini-3.8-flash` and `openai/gpt-5.6-sol` on all three rounds.
Bird and escalator join by session; umbrella is a fresh round because the
smoke pass never got to it.

```
worst case ≤ $4.21 for 9 runs
of which $2.48 is 6 columns on the batch API — half price, within 24h
```

Expected spend is nearer $0.90: three rounds at ~25,000 output tokens per
column is $0.36 of Grok, $0.14 of Gemini and $0.38 of Sol. Not run yet.
