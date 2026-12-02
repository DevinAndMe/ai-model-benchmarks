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
- User: go ahead with both; "$3.35 would be okay, $8 would make me want to cut some challenges"; drop the
  contradictory spec ("kind of lame").
- `batch-plans/glm-5.4-coding-rest-2026-12-02.json`: 9 rounds, hostPin `modal` (shakedown speed varied 2x by host),
  maxSpendUsd 3.50. Dry run: worst case $5.20, versions 2 KB/cat v2.0, tablecloth v1.1, rest v1.0. Started.
- `batch-plans/glm-5.4-quick-ten-2026-12-02.json`: host `modal`, maxUsdPerRun 0.80, maxSpendUsd 2.40. Runs after
  the coding rest. Combined ceilings ~$5.90.
- Coding rest per item: escalator stop Modal 4m44s 80,631 out (~284 tok/s) $0.3554, 30,638 chars with </html>.
  bird stop Modal 3m55s 50,232 out (~215 tok/s) $0.2214, 31,336 chars with </html>.
  slinky stop Modal 2m02s 38,617 out (~319 tok/s) $0.1710, 20,202 chars with </html>.
  2 KB stop Modal 3m04s 65,515 out $0.2892, 3,390-char answer (page size vs 2 KB to check at grading).
  cat stop Modal 3m16s 58,621 out (~299 tok/s) $0.2590, 50,205 chars with </html>.
  unicorn stop Modal 3m15s 54,855 out (~281 tok/s) $0.2423, 48,749 chars with </html>.
  stadium stop Modal 3m02s 58,534 out (~322 tok/s) $0.2583, 29,794 chars with </html>.
  tablecloth stop Modal 4m07s 74,785 out (~303 tok/s) $0.3297, 34,814 chars with </html>.
  hose stop Modal 2m37s 48,326 out (~310 tok/s) $0.2133, 27,829 chars with </html>.
- Coding rest done: 9/9 `stop` with complete pages, $2.34. GLM 5.4 over all 11 coding rounds: $2.82.
- Started GLM 5.3 escalator run.
- GLM 5.3 escalator: stop, Wafer, 964 s, 130,358 out (99.5% of the cap, ~135 tok/s), $0.1825, 34,962 chars
  with </html>.

### Writing rounds (user: "people say the model is horrible at writing")
- `batch-plans/glm-5.4-writing-2026-12-02.json`: email-you-dont-want-to-send `f73d02f0-...` (23 runs, budget
  24,000) and weekend-found-footage-movie `4a088f8d-...` (15 runs, 32,000). Challenge-default budgets (same as every
  entrant), Modal. Both rounds already hold GLM 5.3. Dry run worst case $0.25. Runs after the GLM 5.3 escalator run.
- Results (both stop, Modal): email 72 s, 17,076 out (71% of budget), 1,925-char answer, $0.0758; found footage
  84 s, 14,502 out, 11,045 chars, $0.0657. GLM 5.3 in the same rounds: email 11,031 out / 1,727 chars; found
  footage 1,860 out / 7,033 chars.
- Fired escalator round review (`pnpm review-rounds review-plans/glm-5.4-escalator-2026-12-02.json`).
- Review done: 11/11 judged, gpt-6.1-terra-pro, sync, $0.5814, 165 s. Deck
  `/review/cmx660gea00001cunycapbzeo`. Ledger `data/review-runs/glm-5.4-escalator-2026-12-02.json`.
- Balance before Quick Ten: $367.00 - $363.06 = $3.94. Started Quick Ten (dry run: $0.80 per topic, ceiling $2.40).
- Quick Ten done 08:35-08:36, Modal: tailwind $0.0613 17 s; python $0.10 29 s; rust $0.23 55 s; aws $0.12 34 s
  with 2 answers refused by OpenRouter 402 ("would exceed your available credits given your current in-flight
  requests": in-flight calls are reserved at the 32,000 cap, ~$4.22 for 30 parallel vs ~$3.43 balance).
  `--fill` answered both, $0.0128. Quick Ten total $0.52.
- Grading: tailwind 100.0%, aws 96.7% (question 8: 2 of 3 takes), both written. python and rust NOT graded:
  Docker Desktop not running. Pending: start Docker, then `pnpm check-composite python-quick-ten --new --write`
  and the same for rust-quick-ten.
- User started Docker. python 100.0%, rust 96.7% (question 9: 2 of 3 takes). Both written.
  Quick Ten average 98.3 (python 100 / tailwind 100 / rust 96.7 / aws 96.7), $0.52, 135 s over the four topics.
  Peers (from the Ergo log): Ergo 1.0 99.2 ($0.64), Muse Spark Open 99.2 ($1.56), ERNIE 5.5 Flash free 97.5,
  GLM-5.3-Flash 94.2, Nex-N2.6 94.2, Nemotron 3 Ultra free 93.4, Inkling 91.7, Beam 1.0 91.7.
- Spend today: shakedown $0.48 + coding rest $2.34 + GLM 5.3 escalator $0.18 + writing $0.14 + review $0.58 +
  Quick Ten $0.52 = $4.24.

### Escalator round review (user request mid-run)

User: review on escalator pitting GLM 5.4 vs GLM 5.3, Ergo, Kimi K3.1 Pro, a couple more recent high-mid/large open
weights, a few recent closed (Terra, Sol Pro, Gemini); prefer non-batch runs and newer models; no superseded models
except GLM 5.3.
- Escalator session `51fe8136-...` had no `z-ai/glm-5.3` run (only 5.3-flash, and flashx cut off). No other
  escalator session has sync runs of the closed candidates.
- `batch-plans/glm-5.3-escalator-2026-12-02.json`: adds GLM 5.3 ($0.07/$1.40 per M), 131,072 cap, worst ~$0.18.
- `review-plans/glm-5.4-escalator-2026-12-02.json`: 11 focus models, sync; picks and exclusions in its comment.
  Gemini 4 Neon is a batch run (no wall time, batch price). Order: coding rest -> GLM 5.3 escalator -> review ->
  Quick Ten (one DB writer at a time).

## Public site publish (user request: "publish all the latest model results")

- Last deploy before today: deploy repo 4ceb006, 2026-11-21 (source 062cef8). 31 source commits since, no new
  migrations.
- Private runs since 2026-11-16: 34 on Dec 1-2 (Ergo 1.0 x16, GLM 5.4 x17, GLM 5.3 escalator x1) and 15 on
  Nov 16-18 (Qwen4 Max x7, GPT-6.2 Astra x5, Astra Pro + Sol Pro escalator, Gemini 4 Neon escalator) that the
  Nov 21 publish left out. User chose to publish both sets. The 3 Nov 19 runs on
  `escalator-reversal-disaster-detailed-prompt` stay private (challenge is private).
- Backed up dev.db to `[local path]`, then set `Run.visibility='public'` on the 49 runs
  (createdAt >= 2026-11-16, public non-keepPrivate challenge).
- `pnpm db:publish-snapshot`: schema already current; 1,499 runs, 5,091 turns, 949 artifacts, 20 session reviews
  (41 withheld by the all-entrants-public rule), 88 challenges.
- `pnpm publish-deploy`: source c007dfa -> deploy repo a3fb67f, 198 files, 48 stripped.
