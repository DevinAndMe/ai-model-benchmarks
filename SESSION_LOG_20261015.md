# Session log — 2026-10-15

## NVIDIA Nemotron 3.5 Super VL coding batch plan (not run)

- Source: `frontend/openrouter-model-lineup-changes/20261015-1126.md` (`nvidia/nemotron-3.5-super-vl:free`, released 2026-10-15),
  NVIDIA blog https://blogs.nvidia.com/blog/nemotron-3-5-super-vl/.
- Model: MoE, 120B total / 12B active, text+image+video in, 1M ctx, max completion 131072, supports `reasoning`.
  NVIDIA claims accuracy comparable to Nemotron 3 Ultra (550B) at about 1/5 the parameters. No coding scores are published.
- It succeeds Nemotron 3 Super 120B-A12B, which has the same size and is in the catalog but was never run here.
- Earlier Nemotron runs in dev.db, all on non-coding challenges:
  - 3.5 Lightning (30B-A3B) did 3 runs and all ended `finishReason=length`.
  - 3 Ultra 550B did 1 run (found-footage movie), completed.
  - The nano VL/omni models did 4 video-input runs: 3 failed (video load error or timeout), and the 1 that completed has 0 output tokens.
- No paid twin: the catalog has only the `:free` slug. On launch day the Nvidia endpoint showed 20% uptime over 5 min
  and 61% over 30 min.
- The live probe call could not be made. Reading the API key was blocked, so a 403 gate on the `:free` slug
  (see the free-slugs memory) is still possible.
- `frontend/batch-plans/nemotron-3.5-super-vl-2026-10-15-coding.json`: the 8 Argon CODING items with the model swapped,
  `maxTokens` 131072 (the catalog max), `retries` 1 (because of the uptime), `maxSpendUsd` 1.
- Dry run: 8 runs, worst case $0.00.
- Pending: the user runs the plan. If every run 403s, delete the `:free` rows (per the memory) and wait for a paid slug.

### Run in progress (user started it)

- The free slug is not gated: no 403s.
- Mid-run check: 6 of 8 completed with `finishReason=stop` and 0 failures, and the 7th (neon-unicorn) is running.
- The 6 completed runs used 16k–29k output tokens, and each has a response and an artifact.
  two-kilobyte-wonder's response is 1,757 chars, as its size limit requires.

## Meta Muse Spark Open coding batch plan (not run)

- Source: `frontend/openrouter-model-lineup-changes/20261015-1425.md` (`meta/muse-spark-open`, released 2026-10-15),
  9to5Mac article on the Meta/Apple MLX launch.
- Catalog: HF `meta-models/Muse-Spark-Open-816B-A42B`, 1M ctx, max completion 943718, $1.25/$4.25 per M
  (identical to hosted Muse Spark 1.1–1.3), supports `reasoning`, plus seed/stop/logprobs that Spark 1.3 lacks.
- Earlier Muse runs in the 8 coding rounds: Muse Wonder 8/8 (8k–16k out, $1.93 total); Muse Spark 1.2/1.3 only in
  cybertruck-rally and two-kilobyte-wonder; Glimmer 30B in drop-the-slinky and two-kilobyte-wonder.
- Nemotron 3.5 Super VL run finished: 8/8 completed, 16k–32k output tokens.
- `frontend/batch-plans/muse-spark-open-2026-10-15-coding.json`: the Nemotron plan with the model swapped,
  `maxTokens` 128000 (as Muse Wonder), `retries` 1 (launch day), `maxSpendUsd` 5.
- Dry run: 8 runs, worst case $4.36.
- Wrote `TALKING_POINTS_LATEST_MODEL.md` at the repo root (overwritten per new model video).
- Pending: user runs the plan. Option offered: add Muse Spark 1.3 to the 6 coding rounds it is missing,
  for an old-vs-new comparison at the same price.
