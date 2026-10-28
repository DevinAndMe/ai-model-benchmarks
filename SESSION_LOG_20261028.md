# Session log 2026-10-28

## Leftover blind letters in Round Review prose; judge to Terra Pro

- User: completed reviews still show "Entrant A", "Entrants A and C" in hook lines and slides (e.g. /review/cmvqmllah0004pcun5v42hd2n); the home page now shows hook lines, so reword them to model names. Also switch the round reviewer from Opus 5.5 to gpt-6.1-terra-pro to save OpenRouter credits.
- Causes found: (1) the home page / `/reviews` render `hookLine` raw, without `unblindProse`; (2) bare letters ("level with B") are not matched by `unblindProse` by design.
- `frontend/scripts/_scan-review-blinding.ts` lists prose strings (hookLine + string leaves of sections/slides, minus `entrant`/`quote`/`type`) with a blind-map letter. First run: 302 strings in 45 of 50 completed reviews.
- DB backup: `[local path]`.
- Scan script grew `--rewrite [--manual fixes.json] [--write]`: unblindProse with the deck's shortModel on every prose string, then hand rewrites keyed by field/path. Dry run read clean (no "an <model>" / "the <model>" artifacts).
- Bare-letter check over all prose: one real case, `cmvqmllah…` ranking[1].note "level with B" → "level with gpt-6.1-sol-pro". Manual file in scratchpad (`manual.json`).
- `--write`: 263 strings in 42 reviews rewritten. Rescan: 39 strings in 6 reviews still flagged, all false positives (triage rows "A to D", complaint letters, the `P` key, "Angle C" inside quoted content). `check-db-utf8`: no invalid UTF-8.
- Home/`/reviews` loader (`src/lib/recentRoundReviews.ts`) now runs hookLine through unblindProse, so future blind hook lines render with names.
- Verified: /review/cmvqmllah0004pcun5v42hd2n, /, /reviews all 200 with no "Entrant X" in the HTML.
- Judge: FALLBACK_JUDGE_MODEL → `openai/gpt-6.1-terra-pro`; Benchmark.reviewModel Opus 5.5 → Terra Pro on coding, reasoning, creative-writing, agentic-coding (4 rows, local dev.db); seed.ts map and review-rounds.ts example updated. Left alone: gemini-4-argon on the two visual benchmarks, and the 2 gemini-4-argon + 1 gpt-6.1-sol-pro challenge overrides (sol-pro on psychology-business/the-weekend-found-footage-movie).
- Pricing from the catalog: Terra Pro $1/$5 per M vs Opus 5.5 $4/$20; its description warns pro mode spends far more reasoning tokens.
- Correction (user): nothing is queued. All 50 reviews are completed (the 11 batch reviews had landed before the rewrite, so the rewrite covered them). Public site (Turso) not touched; it still holds the blind text until the next publish.

## particle-1 (Particle AI), ~15:30

- Watcher (`model-watch`, log times are UTC) saw `particle-ai/particle-1` in the feed at 19:28 UTC = 15:28 EDT. `pnpm db:sync-models` a few minutes later did not get it; direct fetches of `/api/v1/models?output_modalities=all` at 15:37 don't list it either. `/api/v1/models/particle-ai/particle-1/endpoints` returns the model with `"endpoints": []`: listed, no provider, not callable. No credits spent.
- What it is (OpenRouter description + cryptobriefing article): agentic coding model post-trained on DeepSeek V4.1 Flash, text+image in; claims ~45% fewer output tokens (28.4–52.2%) and 34.4–51.6% lower cost per task vs the base. Company figures.
- Existing DeepSeek 1017 runs to compare against: 17 coding challenges (11 auto-graded, recorded total ~$0.54), 3 fingerprint samplers, plus medicine/speed/vision/psych singles. So a comparison needs new runs for particle-1 only.
- Nothing submitted. Waiting on the user and on an endpoint.
- User asked to fill DeepSeek 1017 gaps on coding + fingerprints. Fingerprints: already complete (3 takes × 3 samplers, 2026-10-17). Coding: 15 challenges without a run; user said do not run any of them (eve/rosebud stories are weak, others needed pricey post-run image generation) — only on explicit request. Saved as memory `coding_challenges_not_run_by_default`. Nothing submitted; DeepSeek 1017 is already on all 17 default coding challenges.
- ~15:45: particle-1 still 0 endpoints. Gap found in `model-watch`: the known set only grows, so a model announced before it had a provider is never announced again when the provider arrives. Added `lastFeedIds` to the state; a known id absent at the last check and present now is a comeback. Listed within `recentDebutDays` (14) → "Provider up for a new model" at full priority; older → the existing "Model back" notice. Tested on a scratch copy (both cases, single alert then quiet, Pushover/toast off). Ran the real check once to seed lastFeedIds (537 ids, particle known but absent).

## Particle-1 runs, ~16:05

- Watcher "Provider up" alert came in. `pnpm db:sync-models`: +1 new (particle-ai/particle-1). Provider Particle AI, $0.25/$1.00 per M, 1M ctx, 131k max out, text+image in. DeepSeek 1017 is $0.15/$0.60 off-peak, $0.30/$1.20 at weekday peak, so Particle needs ≥40% fewer tokens to be cheaper than off-peak DeepSeek per task.
- OpenRouter key is in the system env (`.env` has an empty placeholder). Balance $23.65 (315 − 291.35).
- Plan `frontend/batch-plans/particle-1-vs-deepseek-1017-2026-10-28.json`: 17 coding items extend the session each DeepSeek 1017 run sits in (tablecloth: the 7-model b7e552d6 round), maxTokens 128000; 3 fingerprint items extend the 10-18 rounds at temperature 1.0, 16k. Sync, maxSpendUsd 4. Dry run: worst case $2.23.
- DeepSeek ceilings were not uniform: cybertruck stopped at length 64,000, the-same-soldier at 40,000, neon and spinning-cat at 128,000. Particle gets 128k everywhere.
- Review lineup (user): particle-1, deepseek-v4.1-flash-1017, gpt-6.1-terra, kimi-k3.1-pro, glm-5.3-flash. GLM 5.3 Flash is $0.026/$0.104 per M; it had coding runs on 2 of 17 (a-hundred-thousand, ship-it-in-1998). Plan `frontend/batch-plans/glm-5.3-flash-fill-2026-10-28.json`: the other 15, same sessions, 128k, sync, worst case $0.20. Started alongside the Particle plan (the reaper only sweeps rows running >1 h).
- Terra is on 11 of the 17 (the graded head-to-head set); missing on a-hundred-thousand, last-one-standing, page-two-again, ship-it-in-1998, spinning-cat-meme, the-same-soldier. Kimi missing only on page-two-again. Reviews go on the 11 rounds where all five will be present.
- User: drop Kimi K3.1 Pro from the reviews, include Haiku 5.5. Review plan `frontend/review-plans/particle-1-small-models-2026-10-28.json` (batch, Terra Pro judge, 11 rounds) focus = particle-1, deepseek 1017, glm-5.3-flash, gpt-6.1-terra, claude-haiku-5.5. Not fired yet.
- Haiku 5.5 ($0.10/$0.50) was in 7 of the 11 rounds; plan `frontend/batch-plans/haiku-5.5-review-fill-2026-10-28.json` fills stadium, tablecloth, garden-hose, contradictory-spec (worst case $0.26), running alongside the other two.
- Particle plan done 16:59: 20/20 completed, $0.8201, 51m56s, every coding run finish_reason stop (no ceiling hits; max 75,067 out on neon and ship-it). spinning-cat failed once, retry completed. Ledger `frontend/data/batch-runs/particle-1-vs-deepseek-1017-2026-10-28.json`.
- Fingerprint takes 2-3 via POST :3058/api/runs/:id/resubmit {temperature 1.0}. A probe with count 0 drew one take (the route clamps count to ≥1); it was a needed take at temp 1.0. All three rounds now 3 takes.
- `pnpm check-fingerprints <slug> --target particle-ai/particle-1` (19 models):
  - random picks: GPT-6 Luna 0.69 (highest pair in the table), Kimi K3.1 Pro 0.49, DeepSeek 1017 0.32. Take 1 shares 9 of 10 picks with a Luna take (73, 4, teal, otter, mango, Lisbon, Maya, …).
  - names: GPT-6.1 Sol 0.18, Pareto 26.9 0.18, GPT-6 Luna 0.18, Pareto 26.10 0.17, K3.1 0.17, DeepSeek 1017 0.16.
  - animation ideas: Sonnet 5.5 0.22, Opus 5.5 0.21, Grok 4.7 0.20, DeepSeek 1017 0.20.
  - Tokens: Particle reasons like DeepSeek 1017 (135–458 reasoning tokens per short take vs DeepSeek 127–442; GPT-6 Luna 18–83).
- Haiku plan done: 4/4, $0.0837, 12m19s.
- GLM 5.3 Flash plan stopped ~17:05 after item 2. OpenRouter routed to Relace (cheapest, $0.104/M out, ~36 tok/s): umbrella ran 30m01s, 64,429 output tokens, finish `error`, response 0 chars, $0, but Run.status completed. Escalator was 17 min in. Killed the batch-run (TaskStop left the pnpm/tsx children alive on Windows; Stop-Process on 3 PIDs), marked the escalator row failed. The app has no OpenRouter provider-preference option for runs; 38 providers serve the model, Z.AI first-party at $0.50/M out.
- Reviews not fired. Waiting on the user: how to get GLM answers (pin a provider / drop GLM).
- User (recording, missed the GLM question): reviews on 4 rounds only — escalator, garden hose, cybertruck, umbrella — without GLM, sync, not batch. Plan `frontend/review-plans/particle-1-four-rounds-sync-2026-10-28.json` (focus particle-1, deepseek 1017, gpt-6.1-terra, claude-haiku-5.5; judge gpt-6.1-terra-pro). The 11-round batch plan `particle-1-small-models-2026-10-28.json` was never fired.
- Fired 4 sync reviews, $0.4817 total (0.1038 / 0.1078 / 0.1617 / 0.1084, ~1 min each):
  - escalator cmvsn3hyv00002gunglmcd3f8: Terra > Particle > Haiku > DeepSeek
  - garden hose cmvsn4uh700012gun1dfi5bdn: Terra > Haiku > DeepSeek > Particle
  - cybertruck cmvsn66it00022gunov8myg9u: Haiku > Terra > Particle > DeepSeek (DeepSeek's answer stops mid-file, its 64k ceiling)
  - umbrella cmvsn7r7100032gunnd5913s5: Haiku > DeepSeek > Terra > Particle (hook: Particle's canopy outline collapses in projection)
- DB backup `[local path].<ts>.before-review-unblind-2`, then `_scan-review-blinding.ts --rewrite --write`: 34 strings in the 4 new reviews; no blind letters left in them.
- Not done: GLM 5.3 Flash on the other 13 rounds (plan stopped; would need a provider pin). The umbrella round holds one empty GLM column (completed, 0 chars).
