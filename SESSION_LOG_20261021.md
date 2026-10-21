# Session log 2026-10-21

## Flint + Mercury 3 coding rounds (for the open-weights comparison)

- Source: `frontend/openrouter-model-lineup-changes/20261021-1709.md`.
  - `recursive/flint-v1.0:free`: open-weight MoE, 2.5B active / 40B total, built for coding agents; HF `RecursiveSI/flint`; 262k ctx, max completion 235,929; supports `reasoning` (no `reasoning_effort`). No paid twin in the catalog.
  - `inception/mercury-3`: diffusion LM, not open-weight (no HF id); 1M ctx, max completion 131,072; $0.10/$0.35 per M. Earlier Mercury runs in dev.db: 2.5 Preview on 5 real-life text challenges only, never a coding round.
  - Both are coding/agentic-purpose models, so the 8 coding rounds fit.
- Plan: `frontend/batch-plans/flint-mercury-3-2026-10-21-coding.json`, the same 8 `extendSession` rounds as the Muse Spark Open / Nemotron / MiniMax plans, both models per item, `maxTokens` 200000 (app ceiling; `resolveMaxTokens` clamps Mercury 3 to 131,072), effort default, `retries` 1, `maxSpendUsd` 1.
- Dry run: 16 runs, worst case $0.56 (estimate uses 200k for Mercury too; real clamp 131,072 → ≤ $0.37). Started in background, log in scratchpad `batch-flint-mercury.log`.
- Facts for the comparison cards:
  - Flint (HF `RecursiveSI/flint` model card): Apache 2.0, 39.8B total / ~2.5B active, knowledge cutoff June 2026, recommends temp 1.0, top-p 0.95, top-k 20 (server applies them when omitted) and an output budget of at least 32,768 tokens on hard problems.
  - Mercury 3 (Unite.AI report, company claims): released Oct 19 (OpenRouter lists Oct 16), closed weights, 1M ctx, 1,068 tok/s claimed; $0.10/$0.35 is a 50% launch discount off $0.20/$0.70.
- The comparison page and talking points will mark Mercury 3 as closed-weight (same price class, not open weights).
