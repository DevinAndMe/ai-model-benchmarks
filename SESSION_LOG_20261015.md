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
