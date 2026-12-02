# Bugfix: `no such column: main.SessionReview.batchId`

**Filed 2026-09-16.** Not yet applied — the UI was in use when this was
diagnosed, and the fix takes the dev server down. Investigation only; no code or
database was changed.

---

## Symptom

Every load of an arena page 500s on the round-review panel's fetch:

```
GET /api/reviews/history?arenaSessionId=8b2f0b0b-… 200 in 53ms
⨯ Error [DriverAdapterError]: SQLITE_ERROR: no such column: main.SessionReview.batchId
    at async GET (src\app\api\reviews\route.ts:96:18)
GET /api/reviews?arenaSessionId=8b2f0b0b-… 500 in 439ms
```

The page itself renders (the 200 above it is the arena payload). What fails is
the panel asking whether this session already has a review.

## Root cause

**One migration was written, committed, and never applied to the local
database.** There is no code bug — `src/app/api/reviews/route.ts:96` is an
ordinary `findFirst` with no `select`, so Prisma asks for every scalar column the
generated client knows about, and the client knows about two columns SQLite has
never heard of.

The two halves are out of step:

| Artifact | State | Evidence |
| --- | --- | --- |
| `prisma/schema.prisma` | has `SessionReview.batchId` + `transportNote` | lines 578, 585 |
| `prisma/migrations/20260910121603_review_batch_api/` | exists on disk | committed in `85489a1` |
| `src/generated/prisma/models/SessionReview.ts` | has `batchId` | regenerated 2026-09-10 08:17 |
| `frontend/dev.db` | **does not have the columns** | `PRAGMA table_info(SessionReview)` stops at `judgeReasoningEffort` |
| `frontend/dev.db` `_prisma_migrations` | **24 rows; newest is `20260818224854_add_run_batch_id`** | 25 migrations exist on disk |

So exactly one migration is pending locally:

```
20260910121603_review_batch_api
  ALTER TABLE "SessionReview" ADD COLUMN "batchId" TEXT;
  ALTER TABLE "SessionReview" ADD COLUMN "transportNote" TEXT;
  CREATE INDEX "SessionReview_batchId_idx" ON "SessionReview"("batchId");
```

Commit `85489a1` ("Add the Fable 5.1 batch-API plan for the-atomic-bandit")
shipped the schema change, the migration, the regenerated client and the route
code together. Everything ran except `pnpm db:migrate`.

### Why `/api/reviews/history` is fine and `/api/reviews` is not

`history` only queries `Run`, and `Run.batchId` landed in its own migration
(`20260818224854_add_run_batch_id`) which **was** applied. Same feature, two
migrations, one applied — which is why the failure looks selective.

## What else is broken by this, beyond the log line

Anything that reads or writes a whole `SessionReview` row is currently dead on
the local DB, not just the panel's poll:

- **Generating a round review** — `POST /api/reviews` writes `transportNote`
  (`route.ts:496`, `:523`) and would fail on the write, after picking a judge.
- **Collecting a batched review** — `collectQueuedReviews()` in
  `src/lib/roundReviewRun.ts:413` and everything `pnpm batch-poll` calls.
- **The review deck page** — `src/app/review/[id]/page.tsx:55,76`, both plain
  `findUnique` calls.

The panel's poll is simply the one that runs on every page load, so it is the
one that filled the console.

## Production is missing it too — and is not broken by that *yet*

Turso, checked read-only on 2026-09-16:

```
turso SessionReview batch cols: []
turso last migrations: [ '20260818224854_add_run_batch_id', … ]
```

The live site does not 500 today only because the batch-API code was never
pushed — `origin/main` is at `f4f83c3`, and `85489a1` plus ten later commits are
still local. **A `publish-deploy` before the Turso migration would 500 the live
review pages on a green Vercel build**, which is the two-step deploy trap
documented in `docs/DEPLOY_DETAILS.md`.

---

## The fix

Five minutes, in this order. Steps 1–2 are the local fix; step 5 is owed before
the next deploy, not now.

1. **Stop the dev server.** `ALTER TABLE` needs a write lock, and the Prisma CLI
   does not set the `busy_timeout` that `src/lib/db.ts` sets for the app — with
   `pnpm dev` up this can fail as `SQLITE_BUSY`. See
   `docs/PRISMA_DB_TROUBLESHOOTING.md`.

2. **Back up first**, per the standing rule:

   ```powershell
   Copy-Item frontend\dev.db "[local path] -Format 'yyyyMMdd-HHmm')-before-review-batch-migration"
   ```

3. **Apply the one pending migration:**

   ```powershell
   cd frontend
   pnpm exec prisma migrate deploy
   ```

   `migrate deploy` rather than `pnpm db:migrate` (`prisma migrate dev`) on
   purpose: `migrate dev` wants a shadow database and can offer to **reset** on
   any drift it finds, and this file is 108 MB of authoring data with no undo.
   `deploy` only plays forward what is missing. Nothing needs regenerating
   afterwards — the client already has the fields.

4. **Verify** — the column exists, the ledger has 25 rows, and the migration
   landed in the file the app actually opens:

   ```powershell
   cd frontend
   sqlite3 dev.db "select count(*) from _prisma_migrations;"                  # -> 25
   sqlite3 dev.db "select name from pragma_table_info('SessionReview') where name in ('batchId','transportNote');"
   sqlite3 dev.db "pragma journal_mode;"                                      # -> wal, unchanged
   ```

   One thing worth a glance while there: `frontend/prisma/dev.db` is a **0-byte
   stray** dated 2026-07-11, left by something that once resolved
   `file:./dev.db` against the schema directory instead of the frontend root. It
   should still be 0 bytes after the migrate. If it grew, the CLI wrote to the
   wrong file and step 4's first check will have failed anyway.

   Then restart `pnpm dev` and reload the arena page: the `/api/reviews` call
   should return `200` with `null` (no review for that session yet) instead of
   `500`.

5. **Before the next deploy, migrate Turso** — separately from shipping code:

   ```powershell
   cd frontend
   pnpm db:deploy-turso        # schema only; publish-snapshot also migrates first
   ```

## Not the fix

- **Clearing `.next` / restarting the dev server.** The column is missing from
  the file on disk; no cache is involved. Restarting hides nothing here, it just
  costs a minute.
- **Adding a `select` to `route.ts:96` to dodge the column.** That would paper
  over a pending migration while three other call sites keep failing, and the
  next `SessionReview` read written by anyone would fail again.

## Worth doing afterwards

Nothing in the repo notices a pending migration — this sat unapplied for six
days and announced itself as a 500 in a UI. A one-line check (`_prisma_migrations`
count vs. `prisma/migrations/*` on disk) folded into whatever already runs at
startup or into the `check-*` family would have caught it on the first `pnpm dev`
after `85489a1`.
