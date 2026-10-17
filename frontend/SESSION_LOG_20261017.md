# Session log 2026-10-17

## New models from `openrouter-model-lineup-changes/20261017-0802.md` + Xing smoke test

- Xing4.0 29B A4B (free) smoke: `batch-plans/xing4.0-29b-a4b-free-2026-10-17-smoke.json`, one extend into
  drop-the-slinky 576dc502, $0 worst case. Run started in background.
- Glimpse (`elorian/glimpse`, $0.60/$3.00, text+image+video in): fits the seven vision-clip challenges that exist
  but were never run (count-the-cuts, the-line-call, how-was-it-done, real-or-generated, what-happens-next,
  who-is-this-for, the-planted-heckler). None has a clip attached; the clip is picked at round time.
- Plan drafted (dry run only): `batch-plans/elorian-glimpse-2026-10-17-vision.json` — car-identification 4f8d3328,
  the-scroll-test 37ae75c5, where-was-this 5030db0e, stream-audit-consultant 6a1938f6 (v1.4 live), gameplay-autopsy
  b2cc0c75. Worst case $0.57.
- Plan drafted (dry run only): `batch-plans/deepseek-v4.1-flash-1017-2026-10-17.json` — 19 rounds where
  deepseek-v4.1-flash already answered (atomic-bandit, agentic-smoke-test, and session-less three-takes excluded).
  No maxTokens override, so the same budget the round gave the original. Worst case $0.49.
- Not planned: Qwen3.7 Plus (batch) — Batch-API twin of a June model. Qwen Image 2.1 Pro/Turbo — image-token
  pricing only ($11.02/M, $4.41/M output image tokens).
