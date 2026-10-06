# Session log — 2026-10-06

Request: batch plans for `mistralai/mistral-large-4-0` (listed 10-06, text+image in,
$0.68/$2.09 per M, max out 262,144, no `reasoning` param → effort dropped).

## Log

### Batch plans

- Round ids from dev.db (Run grouped by arenaSessionId, version vs live checked).
- `batch-plans/mistral-large-4-2026-10-06-coding.json`: the seven Pareto/GPT-6.1 Sol Pro
  coding rounds + drop-the-slinky, Mistral only, maxTokens 250000. Dry run: 8 × 1 model,
  ≤ $4.18. Mistral is under the $3/M batch gate, so it runs synchronously.
- `batch-plans/mistral-large-4-2026-10-06-rest.json`: 19 items, dry run ≤ $9.50 for 49 runs.
  - 5 new rounds for the 10-05 challenges (exactly-fifty, the-performance-review,
    are-you-sure, no-letter-e, the-acrostic-sonnet), lineup Mistral + opus-5.5 +
    gpt-6.1-sol + grok-4.7 + gemini-3.8-flash, batchApi true per item, challenge budgets.
    Only opus-5.5 and gemini-3.8-flash have `:batch` rows; gpt-6.1-sol and grok-4.7 run sync.
  - are-you-sure: batch-run sends turn 1 only; then `pnpm send-followups are-you-sure
    --temperature 0.3` (batch-run default temp is 0.3, send-followups default 0.7).
  - Vision (sync; the batch endpoint is text-only): car-identification 4f8d3328,
    the-scroll-test 37ae75c5, where-was-this 5030db0e, each with Mistral + whichever of
    the four comparators the round lacks.
  - Mistral-only extends: name-100-women, found-footage, labubu, email, translate-video-titles,
    its-never-lupus, drug-interaction-desk, homeowner-help-center-batch, and three older
    coding rounds (last-one-standing, a-hundred-thousand, ship-it-in-1998).
  - Skipped: rounds whose challenge was versioned up (atomic-bandit, same-soldier,
    worth-a-click, read-the-room), vision-clip (video, Mistral takes images only),
    three-takes-flooded-library (sampler).
- Python on Windows writes cp1252 by default: the first write garbled `·`/`—`; re-encoded
  as UTF-8 and re-verified.

## Pending

- Johanna reviews/trims the rest plan, then submits both.
