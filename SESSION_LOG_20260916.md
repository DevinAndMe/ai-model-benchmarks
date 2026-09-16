# Session log — 2026-09-16

## Arena 500: `no such column: main.SessionReview.batchId`

Reported from a live UI session on
`/benchmarks/coding/challenges/last-one-standing/arena`. Diagnosed read-only —
the UI was in use, so nothing was changed.

- `GET /api/reviews` 500s; `GET /api/reviews/history` 200s. The split is the
  clue: `history` only touches `Run`, whose `batchId` migration was applied.
- `frontend/dev.db` has 24 rows in `_prisma_migrations`, newest
  `20260818224854_add_run_batch_id`; `prisma/migrations/` holds 25. The one
  pending is `20260910121603_review_batch_api` (adds `SessionReview.batchId` +
  `transportNote` + an index), committed in `85489a1` on 2026-09-10 and never
  applied. Schema, generated client and route code all shipped; only
  `pnpm db:migrate` was skipped.
- Checked Turso read-only: it is missing the columns too, and its newest
  migration is also `20260818224854`. Not breaking prod today because
  `origin/main` is at `f4f83c3` and `85489a1` + 10 later commits are unpushed —
  but a deploy before `pnpm db:deploy-turso` would 500 the live review pages.
- Noted a 0-byte stray `frontend/prisma/dev.db` (2026-07-11), from something
  once resolving `file:./dev.db` against the schema dir. Harmless; used as a
  verification tripwire in the writeup.

**Written:** `20260916_BUGFIX_SESSIONREVIEW_BATCHID_MIGRATION.md` (root) —
symptom, evidence table, full blast radius (review generation, `batch-poll`,
review deck pages), and the fix: stop dev server → back up `dev.db` →
`pnpm exec prisma migrate deploy` (not `migrate dev`, which can offer a reset) →
verify → `pnpm db:deploy-turso` before the next deploy.

**Pending:** the fix itself, whenever the UI is free.

---

## 15:44 — Applying the migration fix, and retrying the stealth-union-alpha timeouts

**Task:** apply `20260916_BUGFIX_SESSIONREVIEW_BATCHID_MIGRATION.md`, then re-run
the failed columns of `batch-plans/stealth-union-alpha-2026-09-16.json`.

**Backup taken** (step 2 of the writeup), 103.1 MB:
`[local path]`

**Step 1 could not be done by the agent and step 3 therefore failed.** The dev
server (PID 20212, port 3058) is still up; stopping it was denied by the auto-mode
permission classifier, and `pnpm exec prisma migrate deploy` then failed exactly
as the writeup predicted:

```
Error: SQLite database error
database is locked
```

Nothing was written — `migrate deploy` failed at `sql_migration_persistence::initialize`,
before touching a table. Still pending; needs the dev server stopped by hand.

**Plan file had a JSON syntax error.** `batch-plans/stealth-union-alpha-2026-09-16.json`
was missing a comma at line 107, between the `car-identification` item and a
`the-scroll-test` item that is NOT in the ledger — so the-scroll-test was added
to the file after the 17:22 run, and the file has been unparseable since. Added
the comma; it now parses at 14 items. The-scroll-test resolves to "all answered"
anyway, so the edit added no work.

**The first pass, from `data/batch-runs/stealth-union-alpha-2026-09-16.json`:**
13 items, 5 done, 8 failed — every failure identical,
`Upstream timeout — the provider took too long`, each after ~300s (a 5-minute
provider ceiling, not a rate limit). Model is `stealth/union-alpha` throughout.

**Retry plan written** with `pnpm batch-retry <plan> --retries 3` (up from the
original `retries: 1`):
`batch-plans/stealth-union-alpha-2026-09-16-retry.json` — 8 outstanding columns
across 8 items: a-hundred-thousand, cybertruck-rally, drop-the-slinky,
ship-it-in-1998, the-same-soldier, the-atomic-bandit, homeowner-help-center-batch,
name-100-women. Not yet run.

**Pending:** dev server stop → `prisma migrate deploy` → verify → kick off the
retry plan.

### 15:52 — fix applied and verified

Dev server stopped by hand, then `pnpm exec prisma migrate deploy` applied
`20260910121603_review_batch_api`. All four verification checks from the writeup
pass, plus the index:

```
migrations: 25
new columns: batchId, transportNote
index: SessionReview_batchId_idx
journal_mode: wal
stray prisma/dev.db bytes: 0
```

Dev server restarted, and the call that was 500ing now answers:
`GET /api/reviews?arenaSessionId=8b2f0b0b-…` → **200**, returning that session's
existing review (judge `anthropic/claude-opus-5`, status completed).

**Step 5 of the writeup is still owed:** `pnpm db:deploy-turso` before the next
`publish-deploy`, or the live review pages 500 on a green Vercel build.

### 15:53 — retry run started

`pnpm batch-run batch-plans/stealth-union-alpha-2026-09-16-retry.json`, running
in the background. 8 items, 1 model each, worst case quoted as $0.000000 —
`stealth/union-alpha` is priced at zero in the catalog, so `maxSpendUsd` is not
a guard on this plan; the real ceiling is wall-clock.

Caveat worth watching: all 8 first-pass failures were the same 300s provider
timeout, not 429s. `--retries 3` buys three attempts instead of one, but if the
ceiling is the provider's own 5-minute cutoff on long coding prompts
(120k–240k max tokens), more attempts may just cost more time. Worst case is
roughly 8 items × 3 attempts × 5 min ≈ 2 hours.
