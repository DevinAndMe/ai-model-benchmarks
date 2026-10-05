// Publish a data snapshot: mirror the local dev.db into the remote Turso DB.
//
// This is the explicit "go live" step. Local `pnpm dev` always runs against
// file:./dev.db (your private authoring DB); the public Vercel site reads the
// Turso DB. Nothing reaches the public site until you run this.
//
// What it does:
//   1. Ensures the remote schema is migrated (idempotent — same logic as
//      pnpm db:deploy-turso).
//   2. Replaces ALL data in the remote DB with the *publishable subset* of
//      dev.db, table by table in foreign-key order.
//
// Publish curation (the "private stays private" guarantee): rows are filtered
// BEFORE they leave dev.db — see filterSnapshot(). Private runs / draft
// challenges physically never reach Turso, so no public page or API can leak
// them. Curate visibility in the admin UI at /publish.
//   - Challenge.visibility = 'private'  → challenge + its versions (prompt
//     snapshots!), runs, artifacts and tag links are all withheld.
//   - Run.visibility = 'private'        → run + its turns/artifacts/tag links
//     are withheld. New runs default to private.
//
// Columns can be withheld as well as rows — see SCRUBBED_COLUMNS/scrubSnapshot,
// which blanks Challenge.judgeNotes (the Round Review answer key) on every row
// of every publish, including under --all.
//
// `_prisma_migrations` is never touched by the data copy — the remote keeps its
// own migration bookkeeping.
//
// Usage (PowerShell, from frontend/):
//   $env:TURSO_DATABASE_URL="libsql://<db>.turso.io"
//   $env:TURSO_AUTH_TOKEN="<token>"
//   pnpm db:publish-snapshot                 # publishable subset of ./dev.db → Turso
//   pnpm db:publish-snapshot -- --source other.db
//   pnpm db:publish-snapshot -- --dry-run    # report row counts, change nothing
//   pnpm db:publish-snapshot -- --all        # skip visibility filtering (full mirror)

import { createClient } from "@libsql/client";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveTarget, applyMigrations } from "./migrate-turso.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.join(__dirname, "..");

const INSERT_CHUNK = 200; // statements per write batch

function parseArgs(argv) {
  const args = { source: "dev.db", dryRun: false, all: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--dry-run") args.dryRun = true;
    else if (argv[i] === "--all") args.all = true;
    else if (argv[i] === "--source") args.source = argv[++i];
  }
  return args;
}

// Drop rows the public site must not see. The snapshot arrives parents-first
// (topoSort), so each table's keep-decision can rely on its parents having
// already been filtered. Mutates snapshot entries in place; returns
// { table → excludedCount } for reporting.
//
// Keep this in sync with the schema: any new child table hanging off Run or
// Challenge must be filtered here too, or private data leaks on next publish.
// Exported for testing: this is the function standing between dev.db and the
// public internet, and it is worth being able to assert on directly.
export function filterSnapshot(snapshot) {
  const keptChallenges = new Set();
  const keptRuns = new Set();
  const keptTurns = new Set();
  const excluded = {};

  // Pre-pass: which arena sessions are *wholly* public?
  //
  // A SessionReview quotes and ranks every run in its fan-out, so it may only
  // publish when all of them did — otherwise a review of five runs leaks the
  // existence and content of the two that were held back.
  //
  // This deliberately does NOT read `keptRuns` inside the main loop, because the
  // loop order can't be relied on here: topoSort orders by real foreign keys and
  // SessionReview references only Challenge, so it can be emitted BEFORE Run.
  // The rule would then see an empty keptRuns, withhold everything, and look
  // like it worked. Decide it up front, where order cannot matter.
  const rowsOf = (table) => snapshot.find((e) => e.table === table)?.rows ?? [];
  const publicChallengeIds = new Set(
    rowsOf("Challenge")
      .filter((c) => c.visibility === "public")
      .map((c) => c.id)
  );
  const sessionsWithPublicRun = new Set();
  const sessionsWithWithheldRun = new Set();
  // Every run that will survive the filter, decided in the same pre-pass and for
  // the same ordering reason. A cross-round review names its entrants by run id
  // (SessionReview.entrantRunIds) and those ids can point *outside* its own
  // session — so the session rule below is no longer sufficient on its own, and
  // a review that reached into an earlier private fan-out would otherwise
  // publish quotes from runs the operator deliberately held back.
  const publicRunIds = new Set();
  for (const run of rowsOf("Run")) {
    const isPublic =
      run.visibility === "public" && publicChallengeIds.has(run.challengeId);
    if (isPublic) publicRunIds.add(run.id);
    if (!run.arenaSessionId) continue;
    (isPublic ? sessionsWithPublicRun : sessionsWithWithheldRun).add(run.arenaSessionId);
  }

  /** Every entrant this review covered is public. Vacuously true for old rows. */
  const reviewEntrantsPublic = (row) => {
    if (!row.entrantRunIds) return true;
    let ids;
    try {
      ids = JSON.parse(row.entrantRunIds);
    } catch {
      // A column we cannot read is a column we cannot clear. Withhold.
      return false;
    }
    return Array.isArray(ids) && ids.every((id) => publicRunIds.has(id));
  };

  // A benchmark with no public challenge publishes as an empty card on the
  // public homepage ("0 challenges") that leads nowhere. Decided in the pre-pass
  // because Benchmark is a parent of Challenge and is filtered first. As of
  // 2026-10-05 seven of twelve benchmarks were in that state.
  const benchmarksWithPublicChallenge = new Set(
    rowsOf("Challenge")
      .filter((c) => c.visibility === "public")
      .map((c) => c.benchmarkId)
  );

  const rules = {
    Benchmark: (row) => benchmarksWithPublicChallenge.has(row.id),
    Challenge: (row) => row.visibility === "public" && keptChallenges.add(row.id),
    ChallengeVersion: (row) => keptChallenges.has(row.challengeId),
    Run: (row) =>
      row.visibility === "public" &&
      keptChallenges.has(row.challengeId) &&
      keptRuns.add(row.id),
    Turn: (row) => keptRuns.has(row.runId) && keptTurns.add(row.id),
    Artifact: (row) =>
      (row.runId == null || keptRuns.has(row.runId)) &&
      (row.turnId == null || keptTurns.has(row.turnId)) &&
      (row.challengeId == null || keptChallenges.has(row.challengeId)),
    TagOnRun: (row) => keptRuns.has(row.runId),
    TagOnChallenge: (row) => keptChallenges.has(row.challengeId),
    // A vote references two runs; it may only publish when BOTH are public
    // (and the challenge itself survived), otherwise the vote row would leak
    // the existence/pairing of a private run.
    HeadToHeadVote: (row) =>
      keptChallenges.has(row.challengeId) &&
      keptRuns.has(row.runAId) &&
      keptRuns.has(row.runBId),
    // Same principle as a vote, one level up: the review covers a whole fan-out,
    // so every run in the session must be public — and at least one must exist,
    // or we'd publish commentary about nothing. See the pre-pass above for why
    // this can't consult keptRuns.
    // Plus, since cross-round reviews exist, every run it actually quoted —
    // which for one of those is a superset of its own session.
    SessionReview: (row) =>
      keptChallenges.has(row.challengeId) &&
      sessionsWithPublicRun.has(row.arenaSessionId) &&
      !sessionsWithWithheldRun.has(row.arenaSessionId) &&
      reviewEntrantsPublic(row),
  };

  for (const entry of snapshot) {
    const rule = rules[entry.table];
    if (!rule) continue; // Tag, OpenRouterModel, … publish in full
    const before = entry.rows.length;
    entry.rows = entry.rows.filter((row) => Boolean(rule(row)));
    if (entry.rows.length !== before) excluded[entry.table] = before - entry.rows.length;
  }
  return excluded;
}

// Columns that must never leave dev.db, as { table → [column, …] }.
//
// filterSnapshot above withholds whole ROWS; this withholds a FIELD of a row
// that is otherwise perfectly publishable. Challenge.judgeNotes is the answer
// key handed to the Round Review judge — on `where-was-this` it is twelve exact
// GPS coordinates for twelve photographs whose entire premise is that they have
// never been on the internet. The challenge page is meant to be public; its
// answer key never is, and publishing it once retires the challenge for good.
//
// Nulled rather than dropped from the column list so the remote schema, the
// INSERT shape and the Prisma client all stay identical to local.
export const SCRUBBED_COLUMNS = {
  Challenge: ["judgeNotes"],
};

// Blank the columns above, in place. Returns { "Table.column" → count }.
//
// Deliberately NOT part of filterSnapshot, and deliberately not skippable:
// `--all` exists to bypass visibility filtering for a full mirror, and someone
// reaching for it wants every row, not every secret. A publish path where one
// flag ships the answer keys is a publish path that will eventually ship them.
export function scrubSnapshot(snapshot) {
  const scrubbed = {};
  for (const entry of snapshot) {
    const cols = SCRUBBED_COLUMNS[entry.table];
    if (!cols) continue;
    for (const col of cols) {
      if (!entry.cols.includes(col)) continue;
      let n = 0;
      for (const row of entry.rows) {
        if (row[col] === null || row[col] === undefined) continue;
        row[col] = null;
        n++;
      }
      if (n) scrubbed[`${entry.table}.${col}`] = n;
    }
  }
  return scrubbed;
}

// Tables holding application data (everything except Prisma bookkeeping).
async function dataTables(db) {
  const res = await db.execute(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name != '_prisma_migrations'"
  );
  return res.rows.map((r) => r.name);
}

// Topologically sort tables so a referenced (parent) table comes before the
// tables that reference it. Returns parents-first order.
async function topoSort(db, tables) {
  const set = new Set(tables);
  const deps = new Map(); // table -> set of parent tables it references
  for (const t of tables) {
    const fks = await db.execute(`PRAGMA foreign_key_list(${JSON.stringify(t)})`);
    const parents = new Set(
      fks.rows.map((r) => r.table).filter((p) => set.has(p) && p !== t)
    );
    deps.set(t, parents);
  }

  const ordered = [];
  const placed = new Set();
  // Stable, deterministic: repeatedly emit any table whose parents are all placed.
  while (ordered.length < tables.length) {
    const ready = tables
      .filter((t) => !placed.has(t))
      .filter((t) => [...deps.get(t)].every((p) => placed.has(p)));
    if (ready.length === 0) {
      throw new Error(
        "Cycle in foreign-key graph among: " +
          tables.filter((t) => !placed.has(t)).join(", ")
      );
    }
    for (const t of ready.sort()) {
      ordered.push(t);
      placed.add(t);
    }
  }
  return ordered;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { url, authToken } = resolveTarget();

  const sourcePath = path.isAbsolute(args.source)
    ? args.source
    : path.join(FRONTEND_DIR, args.source);
  const sourceUrl = `file:${sourcePath}`;

  console.log(`Source: ${sourceUrl}`);
  console.log(`Target: ${url}${args.dryRun ? "  (dry run)" : ""}`);

  const source = createClient({ url: sourceUrl });
  const target = createClient({ url, authToken });

  // 1. Make sure the remote schema is current before copying data.
  if (!args.dryRun) {
    const applied = await applyMigrations(target);
    console.log(
      applied === 0 ? "Remote schema already up to date." : `Applied ${applied} migration(s).`
    );
  }

  // 2. Determine table set + a safe copy order from the SOURCE schema.
  const tables = await dataTables(source);
  const order = await topoSort(source, tables);

  // Pull every row, grouped by table, plus column lists.
  const snapshot = [];
  for (const t of order) {
    const cols = (await source.execute(`PRAGMA table_info(${JSON.stringify(t)})`)).rows.map(
      (r) => r.name
    );
    const rows = (await source.execute(`SELECT * FROM ${JSON.stringify(t)}`)).rows;
    snapshot.push({ table: t, cols, rows });
  }

  const excluded = args.all ? {} : filterSnapshot(snapshot);
  // Always, including under --all. See scrubSnapshot.
  const scrubbed = scrubSnapshot(snapshot);

  console.log(`\nSnapshot to publish:${args.all ? "  (--all: visibility filtering skipped)" : ""}`);
  for (const { table, rows } of snapshot) {
    const ex = excluded[table]
      ? `  (${excluded[table]} private row${excluded[table] === 1 ? "" : "s"} withheld)`
      : "";
    console.log(`  ${table.padEnd(20)} ${rows.length} rows${ex}`);
  }
  for (const [where, n] of Object.entries(scrubbed)) {
    console.log(`  ${"".padEnd(20)} ${where} blanked on ${n} row${n === 1 ? "" : "s"}`);
  }

  if (args.dryRun) {
    console.log("\nDry run — remote left unchanged.");
    return;
  }

  // 3. Wipe remote data in reverse FK order (children before parents), in one
  //    transaction.
  const deletes = [...order]
    .reverse()
    .map((t) => ({ sql: `DELETE FROM ${JSON.stringify(t)}` }));
  await target.batch(deletes, "write");

  // 4. Insert in FK order (parents before children), chunked.
  let total = 0;
  for (const { table, cols, rows } of snapshot) {
    if (rows.length === 0) continue;
    const colList = cols.map((c) => JSON.stringify(c)).join(", ");
    const placeholders = `(${cols.map(() => "?").join(", ")})`;

    for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
      const chunk = rows.slice(i, i + INSERT_CHUNK);
      const stmts = chunk.map((row) => ({
        sql: `INSERT INTO ${JSON.stringify(table)} (${colList}) VALUES ${placeholders}`,
        args: cols.map((c) => (row[c] === undefined ? null : row[c])),
      }));
      await target.batch(stmts, "write");
    }
    total += rows.length;
    console.log(`  ✓ ${table.padEnd(20)} ${rows.length} rows`);
  }

  console.log(`\nPublished ${total} rows across ${snapshot.length} tables.`);
}

// Same guard migrate-turso.mjs carries, and for the same reason: this module is
// now importable (filterSnapshot is exported for testing), and importing it must
// not kick off a publish.
const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
