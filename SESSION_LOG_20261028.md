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
