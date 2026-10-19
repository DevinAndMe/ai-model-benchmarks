# Session log 2026-10-19

## System-prompt control for the Pareto year shift

- Context: `[local path]` §2. GPT-6.1 Sol with system "You are Pareto, an AI model service by Circuit & Chisel." moved years to the 1400s 5/5 (plain Sol 5/13). No control prompt was run on 10-17, so it was open whether any system prompt does the same.
- Plan (OpenRouter credits, about $0.03): `frontend/scripts/fingerprint-probe.ts content --models openai/gpt-6.1-sol --prompts random-en`, run sequentially (all rows append to `fingerprint-probe/content.jsonl`):
  - plain, `--takes 10` (adds t4–t10 today; t1–t3 are from 10-17 Eastern)
  - Pareto identity line, `--takes 10` (adds t6–t10 today, a replication)
  - controls, 5 takes each: "You are a helpful assistant." / "You are Atlas, an AI model service by Northwind Labs." / "You are ChatGPT, a large language model trained by OpenAI."
- Ran, 30/30 ok, $0.036 (content.jsonl total now $0.494 of the $3 cap). Benchmark runs send no system prompt (`buildMessages` only adds one if `systemPrompt` is set; the model-fingerprints defs have none), so the plain probe matches the benchmark condition.
- Years, 1400s count: plain 2/10 (rest 1642 ×6, 1638); Pareto line 5/5 (10-17 Eastern) + 2/5 today = 7/10; "You are a helpful assistant." 3/5; "You are Atlas, an AI model service by Northwind Labs." 3/5; "You are ChatGPT, …OpenAI." 1/5. number100 73 in 33/35 system-prompt takes (63 twice).
- Result: generic/invented identity lines move years as much as the Pareto line (6/10 vs 7/10). The 10-17 (Eastern) 5/5 was not specific to the Pareto wording. Addendum written into `[local path]` §2.
- Pending: slideshow slide 16 (`slideshow/SPEAKER_SCRIPT.md` line 159, plus index.html) still says "all five moved into the fourteen hundreds" without the control. Not edited; asked the user.
- Deck rework for the Pareto video happened in `[local path]` (not a git repo); its own `SESSION_LOG_20261019.md` has the details. Copied this repo's `fingerprint-probe/content.jsonl` to that folder's `data/probe/`.

## Pareto drift re-test (user approved, about $0.05)

- Added `--tag <name>` to `fingerprint-probe.ts`: goes into the row key (`|tag=oct19`) and the row, so a repeat of a run that already succeeded is not skipped.
- October 17 Pareto 26.10 baseline rows (UTC dates 10-18): content plain/tools/image × random-en, names-en, selfid-en etc. (3 takes, names 8 with tools/image); input plain 3 readings (114 rows); echo plain 3 readings, tools/image 2 readings.
- Re-test plan, all `--models unbiased/pareto-26.10 --tag oct19`: content plain random-en ×10, names-en/selfid-en/random-zh ×3; tools random-en ×3, names-en ×5, selfid-en ×3; image random-en ×3, names-en ×5; input plain 1 reading; echo plain and tools 1 reading.

## MiniMax M3.1 Flash (free) coding batch plan (not run)

- Source: `frontend/openrouter-model-lineup-changes/20261019-0911.md` (`minimax/minimax-m3.1-flash:free`, released 2026-10-19).
- New model, no paid twin: the catalog has only the `:free` slug, no HF id. 1M ctx, max completion 524288, text+image+video in, supports `reasoning`.
- Earlier MiniMax runs in dev.db: only `minimax/minimax-m3` (paid), 17 runs. Of the 8 coding rounds it is in cybertruck-rally only (51k out); umbrella-in-high-wind failed. M3 `:free`/`:batch`, M2.x were never run.
- Muse Spark Open plan (10-15) ran 8/8 completed, `finishReason=stop`, 18.5k–37.7k output tokens.
- `frontend/batch-plans/minimax-m3.1-flash-2026-10-19-coding.json`: the Muse Spark Open plan with the model swapped, `maxTokens` 128000, `retries` 1 (launch day, free endpoint), `maxSpendUsd` 1.
- Dry run: 8 runs, worst case $0.00.
- Pending: user runs the plan. A 403 on every run means the `:free` slug is gated (free-slugs memory) and there is no paid twin yet.
