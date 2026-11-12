# Session log 2026-11-12

## Gemini 4 Hydrogen on the coding set + Kimi K3.1 Pro gaps (user: "a new model dropped ... gemini 4 hydrogen! We have to run it on our coding tests"; Kimi K3.1 Pro now has a batch endpoint, check with user before re-running)
- Catalog: `google/gemini-4-hydrogen` and `moonshotai/kimi-k3.1-pro:batch` were already synced today (lineup file `frontend/openrouter-model-lineup-changes/20261112-1316.md`).
  - Hydrogen: created 2026-11-12, $1.50 in / $7.50 out per M, 1,049k ctx, max out 943,718, text+image+file+audio+video -> text. Description: "high-efficiency workhorse model of the Gemini 4 family ... agentic workflows, coding and multi-model routing". General-purpose, fits the coding set. No `:batch` row, so it runs synchronously.
  - Kimi `:batch` row: $0.70 in / $6.00 out per M vs sync $0.2375 / $8.79. Output 32% cheaper, not half; input dearer.
- Current coding set = the 12 rounds Nex-N2.6 ran on 11-10 (escalator, umbrella, bird, slinky, cybertruck, 2 KB, cat, unicorn, stadium, tablecloth, hose, contradictory spec); Carbon ran 10 of them (no hose, spec). Session ids from `batch-plans/nex-n2.6-coding-part{1,2,3}-2026-11-10.json` + `nex-n2.6-umbrella-2026-11-10.json`.
- Kimi K3.1 Pro (dev.db): completed `stop` runs on all 12 (10-23 / 10-26), all graded. No coding gap.
- Kimi K3.1 Pro Quick Ten: 0 runs on all 4 topics (python, tailwind, rust, aws). Sessions from `batch-plans/glm-5.3-flash-quick-ten-2026-11-10.json`.
  `scripts/composite-run.ts` has no batch-API path, so Quick Ten for Kimi would be synchronous unless that is built.
- Carbon on the batch API (11-10) stopped at exactly 32,768 tokens on slinky, stadium, 2 KB (`length`); the batch path may cap output at 32k. Matters for any batched coding rerun, not for Quick Ten (32,000/answer).
- Settings for Hydrogen = Carbon's: 131,072 ceiling, temp 0.3, provider-default reasoning (no effort field), retries 0. Shakedown on umbrella first, then the other 11.
- No batch-run/composite-run process running at start.
- Kimi plan written but NOT run: `frontend/batch-plans/kimi-k3.1-pro-quick-ten-2026-11-12.json` (host moonshotai/mxfp4 = $2/$10 per M; all 19 completed Kimi runs used Moonshot AI). Dry run ≤ $38.00. User: skip Kimi.
- Hydrogen shakedown (umbrella, sync): run cmwdvk04d0000jkun9ewsw80g, `stop`, 408 in / 33,729 out, $0.2536, 213 s, host Google, 69,039-char page ending in </html>. Ledger data/batch-runs/gemini-4-hydrogen-shakedown-2026-11-12.json.
- `google/gemini-4-hydrogen:batch` appeared on OpenRouter during the shakedown: $0.75 / $3.75 per M (half). User: "use that to save me money".
- dev.db backup [local path] (quick_check ok), then `pnpm db:sync-models` (the user also ran it). Catalog now has the :batch row. Preset report: gemini-4-argon outranked by hydrogen in text/vision/clip/judge slots; glm-5.3-flash vs flashx-legal (clip). Not acted on.
- `batch-plans/gemini-4-hydrogen-coding-rest-2026-11-12.json` switched to batchApi: dry run ≤ $5.41 for 11 (sync would be ≤ $10.82).
- Open risk before submitting: Carbon batched stopped at exactly 32,768 on 3 of 10; Hydrogen's sync umbrella already used 33,729. If the batch path caps at 32k, several Hydrogen columns come back cut off, and a submitted batch can't be cancelled.
- Slinky probe submitted ~13:3x (plan gemini-4-hydrogen-batch-probe-slinky-2026-11-12.json, ≤ $0.49); rest plan trimmed to 10 items, ≤ $4.92. Collecting with `pnpm batch-poll --watch=120` (log scratchpad hydrogen-poll.log).
- Slinky probe landed: run cmwdwsnlv0000coun5xh685fn, `stop`, 1,372 in / 37,557 out, $0.1419 billed, 22,374-char page ending </html>. No 32k cap on Hydrogen's batch path. Submitting the other 10 batched (user's rule).
- Other 10 Hydrogen rounds submitted batched (10 queued). Poller: `pnpm batch-poll --watch=300` (scratchpad hydrogen-poll2.log).
- User asked again: run Kimi K3.1 Pro on the 10-packs in batch mode?
  - Blocker: runExecution refuses composite challenges for the batch API ("a composite challenge sends each question separately"); composite-run has no batch path. Needs building: 30 requests per run, batch-poll assembling them into one composite run.
  - `moonshotai/kimi-k3.1-pro:batch` endpoints: only `sail-research/fp4` ($0.70 / $6.00). Kimi's 19 completed runs were all Moonshot AI (mxfp4, $2 / $10). Sync sail-research/fp4 is $1.40 / $9.35.
  - Worst cases at 32,000/answer × 120 calls: batched ~$23.1; sync Moonshot $38.00 (plan cap); sync Sail fp4 ~$36.
- User: skip Kimi 10-packs for now, asked why so expensive, mxfp4 vs fp4, why assemble; wants other options to discuss (e.g. fewer tokens).
  - Measured Quick Ten usage, 8 larger models (Muse Spark Open, Nemotron Ultra, Beam, GLM-5.3-Flash, Nex, Inkling, ERNIE, Gemini 3.8 Flash): 8,512-169,584 output tokens per topic (30 calls); largest single call 32,000 (cap) on 5 runs.
  - Composite spend cap (`maxUsdPerRun`): checked before each question is sent, runExecution.ts:894; COMPOSITE_CONCURRENCY = 4, so up to 4 in-flight calls can overshoot the cap (≤ 4 × $0.32 at Moonshot).
  - Proposed (not run): AWS alone first, 32,000/answer, maxUsdPerRun $1.00, plan concurrency 1 → worst ≈ $2.29.
- Hydrogen 10 batched: poller relaunched as tracked background job (scratchpad hydrogen-poll3.log); first `&` poller died with its shell, nothing lost.
- Hydrogen batched 10 all settled by ~19:3x. 11 of 12 rounds `stop` with complete pages (24,610-57,994 out tokens). Total Hydrogen spend $2.0667 over 12 runs.
- two-kilobyte-wonder: `length` at exactly 65,536 completion tokens (65,533 reasoning, no reasoning text returned, content empty), native_finish_reason CONTINUATION, $0.2463. Plan asked 131,072.
  Same pattern as Carbon batched (stopped at exactly 32,768 on 3 of 10). Highest Hydrogen sync answer so far 33,729, so it is not yet known whether the 65,536 stop is the batch path or Google's own output limit for this model.
- Pending (user's call): rerun 2 KB synchronously (≤ $0.98 at 131,072); grading the 11 pages (grade-round, read HOW_TO_GRADE_RESULTS.md first).
