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

### 503 during the rest-plan batch run: credits or not? (afternoon)

Question: did the 503 near the end of the recorded run mean OpenRouter credits ran out, and
does the UI say so when they do.

Evidence (dev.db `Run` rows from 2026-10-06 + `frontend/data/batch-runs/mistral-large-4-2026-10-06-rest.json`):
- 14:40 UTC, the-scroll-test + where-was-this: Opus/GPT/Grok/Gemini columns failed **402**,
  two texts: "This request would exceed your available credits given your current in-flight
  requests" and "requires more credits, or fewer max_tokens … can only afford 39348". Batch-run
  printed "Out of credits (402)"; the retries completed.
- 14:55 + 14:56, the-email-you-dont-want-to-send (session f73d02f0): **503**, upstream text
  "Mistral (503): Service unavailable." Provider outage, not credits: OpenRouter checks the
  balance before routing (that's the 402), and Mistral runs completed at 14:54 and 14:58.
- 15:04–15:07, last-one-standing (session 8b2f0b0b): three Mistral attempts failed "terminated"
  (undici: connection closed mid-body) after 82–205 s.
- Both rounds still lack a Mistral column.
- Balance now (GET /api/v1/credits): $229.50 bought, $229.28 used → **$0.22 left**.

Gaps found: a reopened Arena round showed the raw first line ("402 This request …") instead of
friendlyError's copy; the 402 copy didn't distinguish the in-flight reservation case; a credit
error arriving as a 200-with-error payload (non-numeric code → 502 stand-in) would read as
"provider error, usually transient"; 5xx headline dropped the provider's name.

Changes:
- `arenaShared.ts`: `creditError()` checked before the status switch in `friendlyError` (text-matched,
  so a 200-with-error credit failure is caught too); separate copy for the in-flight reservation
  402 and the "can only afford N" 402. ≥500 headline leads with the provider's line when present.
  Bare `terminated` → "Connection closed mid-response".
- `openrouter.ts`: `storedRunErrorStatus()` (externalMeta.status, else leading NNN of errorMessage).
- `arena/page.tsx`: restored failed columns headline via `friendlyError` (previously the raw first line).
- Arena doc entry for friendlyError updated.
- Verified with a scratch tsx script over all 11 failed rows from today: 402s → credit copy,
  503s → "Mistral (503): Service unavailable — provider-side…", terminated → dropped-connection copy.
  tsc + eslint clean. Dev server was not running, so not checked in the browser.

Pending:
- Add credits ($0.22 left) before anything else runs.
- Re-run Mistral on the-email-you-dont-want-to-send (f73d02f0) and last-one-standing (8b2f0b0b).
