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
- Pending: the 11 queued batch reviews were submitted as Opus 5.5 and will land with blind prose; re-run `npx tsx scripts/_scan-review-blinding.ts` after they land. Public site (Turso) not touched; it still holds the blind text until the next publish.
