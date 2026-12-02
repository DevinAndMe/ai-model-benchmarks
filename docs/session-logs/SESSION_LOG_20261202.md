# Session log 2026-12-02

## Z.ai GLM 5.4 (z-ai/glm-5.4)

User: "z-ai/glm-5.4 just dropped ... run it through the cybertruck rally and umbrella challenge, see how expensive it
is (put in a token cap), estimate how much it might cost to run the rest to do a video, and then pick if we also want
to run more and/or the ten-pack challenges. See last night, when amazon ergo dropped....same approach" (Ergo section
of `docs/session-logs/SESSION_LOG_20261201.md`).

- Catalog (synced 07:21, `frontend/openrouter-model-lineup-changes/20261202-0721.md`): Z.ai flagship, first with
  native vision (text/image/video in), "Loop Transformer" architecture, reasoning + coding. $1.40 in / $4.40 out per
  M, 1,049k ctx, released 2026-12-02.
- Endpoints (7): PrimeIntellect $0.40/$2.464 max 131,072; Inferact vLLM (mxfp8), Modal, Friendli (zdr), Crusoe
  (fp8) all $1.40/$4.40 max 943,718; BaseTen (fp8) max 262,144; Z.AI (fp8) max 131,072. All support temperature,
  reasoning, reasoning_effort.
- OpenRouter balance at start: $367.00 - $359.92 = $7.08.
- Plan: `frontend/batch-plans/glm-5.4-shakedown-2026-12-02.json` (same rounds as Ergo: cybertruck
  `b4d77d6c-...`, umbrella `8d40774d-...`; 131,072 cap, default reasoning, temp 0.3, sync, retries 0,
  maxSpendUsd 1.25). Worst case $0.58 per item, $1.16 total.
- Dry run: 1 model per item, v1.0 on both, worst case $1.16. Started at 07:24 in the background.
- cybertruck-rally: `stop`, Modal, 2m34s, 724 in / 53,085 out (~344 tok/s), $0.2346, 47,565 chars with </html>.
- umbrella-in-high-wind: `stop`, Friendli, 5m49s, 375 in / 56,094 out (~161 tok/s), $0.2473, 30,296 chars with
  </html>. Shakedown total $0.4819. Same model, half the tok/s on Friendli vs Modal: host choice moves speed.
- Balance after: ~$6.60 (credits endpoint lags a few cents).
- Estimate for the rest (at ~55k out per round, catalog price): coding rest 10 rounds worst case $5.78 at the cap,
  expected ~$2.40 (guess, $1.50-3.50). Quick Ten 4 topics: Ergo was $0.64 at $3/M; GLM at $4.40/M guess ~$0.95;
  uncapped worst case 30 x 32,000 x $4.40/M = $4.22 per topic. Pending: user picks.
