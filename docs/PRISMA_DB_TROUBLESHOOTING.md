# Prisma / SQLite troubleshooting

Read this when a script dies on a database error rather than on anything it was
trying to do. Every entry is something that has already cost a run.

The rule this file exists to enforce: **a symptom that comes back is the bug.**
If the answer to a recurring failure is "stop the dev server and try again", the
failure has not been fixed — it has been scheduled for later. Each section below
records the root cause, the evidence, and the dead end that looked like an answer.

---

## The one fact underneath most of this

`dev.db` is a single SQLite file with **two writers that do not know about each
other**:

- the Next dev server (`pnpm dev`, port 3058), and
- whatever script is running — `batch-run`, `create-challenges`, `db:sync-models`,
  any `check-*`.

The app and the scripts both go through `src/lib/db.ts`, both open their own
connection, and neither coordinates with the other. Almost every mystery in this
file is that sentence with a different error message on top.

Production is not affected: Turso serves the remote database and has no file
lock. This is a local-authoring problem only.

---

## "Transaction already closed" — it is SQLITE_BUSY wearing a disguise

**Measured 2026-08-26.** Cost: a lineup run died before a single model was called.

### Symptom

```
batch-run failed:
Invalid `prisma.run.updateMany()` invocation in
  scripts/batch-run.ts:920:38
Transaction API error: Transaction already closed: A rollback cannot be
executed on a committed transaction.
```

The message names neither a lock nor another process, and the call it points at
(`reapOrphans()`) is an `updateMany` that **matches zero rows**. It reads exactly
like a Prisma bug. It is not one.

### What it really is

The dev server was running. Not doing anything — just open. With it up:

```
READ        OK — 0 running rows
RAW UPDATE  FAILED: SQLITE_BUSY: database is locked
updateMany  FAILED: Transaction already closed ...
```

With it stopped, all three pass. Reads work, **every** write fails, and
`updateMany` is simply reporting the `SQLITE_BUSY` badly.

Three things had to be true at once:

1. **`busy_timeout` was 0.** SQLite's default. The loser of a lock race does not
   wait — it fails on the spot.
2. **The file was in rollback-journal mode** (`journal_mode=delete`), where a
   reader blocks a writer *at commit*, when the writer needs an EXCLUSIVE lock.
3. **The dev server holds read connections open.** It never had to write. Being
   open was enough to break every script that writes.

### The dead end — do not repeat this

```sh
sqlite3 dev.db "BEGIN IMMEDIATE; ROLLBACK; select 'WRITE LOCK ACQUIRED OK';"
```

This **succeeds the whole time the database is unwritable**, and it nearly closed
the investigation with "the file isn't locked, so it's a Prisma bug."

`BEGIN IMMEDIATE` takes a RESERVED lock, and RESERVED coexists with readers. The
conflict happens at COMMIT, where the writer needs EXCLUSIVE. A lock probe that
never commits proves nothing. Use the diagnostic below instead.

### The fix, both halves

- **`dev.db` is in WAL mode.** In WAL, readers and writers no longer block each
  other, which is the collision that actually happened — the dev server was only
  reading. This is a persistent property of the file, not a connection setting.
- **`src/lib/db.ts` sets `PRAGMA busy_timeout = 5000`** on `file:` URLs. WAL still
  allows only one writer at a time, and the app and a batch run genuinely both
  write runs, so that case now waits instead of failing instantly. Remote Turso
  URLs are skipped.

Verify either at any time:

```sh
cd frontend
sqlite3 dev.db "pragma journal_mode;"   # -> wal
```

### If it comes back

`journal_mode` is per-file and survives everything except someone setting it
back. A restored backup made before 2026-08-26 will be in `delete` mode and will
reintroduce this exactly. After restoring any older `dev.db`:

```sh
sqlite3 dev.db "pragma journal_mode=WAL;"
sqlite3 dev.db "pragma integrity_check;"
```

Switching journal mode needs exclusive access, so **stop the dev server first** —
otherwise it fails with `Error: stepping, database is locked (5)`.

---

## The 30-second diagnostic

When a script fails on anything database-shaped, find out whether reads work and
writes don't before theorizing. Drop this in `frontend/scripts/_probe.ts`, run it,
delete it. It mutates nothing — every where-clause matches zero rows.

```ts
import "dotenv/config";
import { prisma } from "@/lib/db";

const oneLine = (e: unknown) =>
  (e instanceof Error ? e.message : String(e)).split("\n").filter(Boolean).pop();

async function main() {
  try {
    console.log("READ       OK —", await prisma.run.count({ where: { status: "running" } }));
  } catch (e) { console.log("READ       FAILED:", oneLine(e)); }

  try {
    await prisma.$executeRawUnsafe(
      "update Run set errorMessage = errorMessage where id = '__no_such_id__'"
    );
    console.log("RAW WRITE  OK");
  } catch (e) { console.log("RAW WRITE  FAILED:", oneLine(e)); }

  await prisma.$disconnect();
}
main();
```

```sh
cd frontend && pnpm exec tsx scripts/_probe.ts
```

**Reads pass and writes fail** → a lock. Find the other process (below).
**Both fail** → the connection, the adapter or `DATABASE_URL`, not a lock.

Finding the other process (PowerShell):

```powershell
Get-NetTCPConnection -LocalPort 3058 -State Listen    # the dev server, if it is up
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Select-Object ProcessId, CommandLine | Format-Table -Wrap
```

Watch for `prisma studio` (port 5555) as well as `next dev` — it holds
connections the same way and is easier to forget about.

---

## Things that are not the fix

- **"Delete `.next` and restart."** It has never been the cause of a database
  error and it will appear to work once, because restarting the dev server drops
  its connections. That is the lock clearing, not the cache.
- **Retrying the command.** With `busy_timeout` at 0 this is a coin flip that
  bills real money when it lands mid-run.
- **`prisma generate`.** Needed after a schema change (see `pnpm db:migrate`
  in `frontend/scripts/README.md`), and irrelevant to lock errors.

---

## Before any destructive database change

Copy the file first. There is no undo and every relation on `Challenge` is
`onDelete: Cascade` — deleting one row takes its runs, turns, artifacts,
head-to-head votes and session reviews with it, quietly, in one transaction.

```powershell
Copy-Item frontend\dev.db "[local path] -Format 'yyyyMMdd-HHmm')-before-<what>"
```

When deleting a challenge, guard the delete rather than trusting a count you read
a minute ago:

```sql
delete from Challenge
where slug = '<slug>' and id not in (select challengeId from Run);
```

That can only ever remove a row with no runs. See
`challenge-defs/AUTHORING_CHALLENGES.md` §7 for the full rename/delete checklist.

---

## Related, documented elsewhere

- **Deploying is two steps** — `publish-deploy` ships code only; the Turso
  migration is separate, and skipping it 500s the live site on a green Vercel
  build. `docs/DEPLOY_DETAILS.md`.
- **A prompt has two homes**, and the app's copy is often the newer one. Run
  `pnpm check-prompt-drift` before `create-challenges --update`.
  `challenge-defs/AUTHORING_CHALLENGES.md` §8.
