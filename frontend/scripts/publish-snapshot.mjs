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
//   pnpm db:publish-snapshot -- --all        # skip visibility checks (keepPrivate still applies)
//   pnpm db:publish-snapshot -- --target-file ../scratch/public.db
//                                            # rehearse into a local file instead of Turso

import { createClient } from "@libsql/client";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveTarget, applyMigrations } from "./migrate-turso.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.join(__dirname, "..");

const INSERT_CHUNK = 200; // statements per write batch

function parseArgs(argv) {
  const args = { source: "dev.db", dryRun: false, all: false, targetFile: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--dry-run") args.dryRun = true;
    else if (argv[i] === "--all") args.all = true;
    else if (argv[i] === "--source") args.source = argv[++i];
    else if (argv[i] === "--target-file") args.targetFile = argv[++i];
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
// public internet, and it is worth being able to assert on directly
// (scripts/publish-snapshot.test.mjs).
//
// `all` (the --all flag) skips the visibility checks and nothing else. Two
// rules hold under it as well:
//   - Challenge.keepPrivate: withheld with everything under it, always. The
//     flag exists so that no bulk switch can publish those prompts, and --all
//     is a bulk switch.
//   - A challenge with no publishable *completed* run is withheld. It would be
//     a prompt with nothing under it; the public site lists only challenges
//     that have results. (Locally they stay listed behind "Show empty".)
// Benchmarks that never publish, with every challenge, run and review under
// them, whatever any row's visibility or keepPrivate says and under --all.
// Keyed by slug rather than a column so that a challenge added to one of
// these later is withheld without anyone having to remember to lock it.
// "controversial": the user's call on 2026-11-14, no link and no challenge on
// the public site, ever.
export const WITHHELD_BENCHMARK_SLUGS = new Set(["controversial"]);

export function filterSnapshot(snapshot, { all = false } = {}) {
  const keptChallenges = new Set();
  const keptRuns = new Set();
  const keptTurns = new Set();
  const excluded = {};

  // SQLite has no boolean type; libsql hands back 0/1. Absent (a source DB
  // older than the column) reads as false.
  const isTrue = (v) => v === true || v === 1 || v === 1n || v === "1" || v === "true";
  const runShown = (r) => all || r.visibility === "public";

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
  const withheldBenchmarkIds = new Set(
    rowsOf("Benchmark")
      .filter((b) => WITHHELD_BENCHMARK_SLUGS.has(b.slug))
      .map((b) => b.id)
  );
  const challengeShown = (c) =>
    !isTrue(c.keepPrivate) &&
    !withheldBenchmarkIds.has(c.benchmarkId) &&
    (all || c.visibility === "public");
  // Challenges that pass their own checks, before the has-results rule.
  const shownChallengeIds = new Set(
    rowsOf("Challenge")
      .filter(challengeShown)
      .map((c) => c.id)
  );
  // ...and of those, the ones with at least one completed run that publishes.
  // A failed run does not count: it shows an error message, not a result.
  const challengesWithResults = new Set(
    rowsOf("Run")
      .filter((r) => r.status === "completed" && runShown(r) && shownChallengeIds.has(r.challengeId))
      .map((r) => r.challengeId)
  );
  const publicChallengeIds = new Set(
    [...shownChallengeIds].filter((id) => challengesWithResults.has(id))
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
    const isPublic = runShown(run) && publicChallengeIds.has(run.challengeId);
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
      .filter((c) => publicChallengeIds.has(c.id))
      .map((c) => c.benchmarkId)
  );

  const rules = {
    Benchmark: (row) => benchmarksWithPublicChallenge.has(row.id),
    Challenge: (row) => publicChallengeIds.has(row.id) && keptChallenges.add(row.id),
    ChallengeVersion: (row) => keptChallenges.has(row.challengeId),
    Run: (row) =>
      runShown(row) &&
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

// Turn columns cut down on every publish, `--all` included.
//
// Turn.rawResponse is the provider's whole completion payload, and on
// 2026-11-13 it was 336 MB of a 435 MB dev.db: base64 images from the image
// models (one row 7.8 MB), reasoning text, the reasoning again as
// reasoning_details, and the answer again as message.content. The public site
// reads `usage` out of it for the run page's token line, and nothing else (the
// reasoning viewer is admin-only and stripped from the deploy). So the public
// copy keeps a whitelist of small metadata fields: usage, finish reasons, a
// refusal if there was one, ids. Measured: 336 MB down to a few MB.
//
// Turn.messages (28 MB, the chat history with every prompt again) is read by no
// public page at all, so it publishes as null — the value legacy rows already
// carry, which every reader handles.
//
// If a public page ever shows reasoning, keep `choices[0].message.reasoning`
// here; the projection is the one place to change.
const RAW_TOP_KEEP = ["id", "model", "provider", "object", "created", "system_fingerprint", "usage"];
const RAW_CHOICE_KEEP = ["index", "finish_reason", "native_finish_reason"];

export function slimRawResponse(raw) {
  if (typeof raw !== "string") return raw ?? null;
  let obj;
  try {
    obj = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const out = {};
  for (const k of RAW_TOP_KEEP) if (obj[k] !== undefined) out[k] = obj[k];
  if (Array.isArray(obj.choices)) {
    out.choices = obj.choices.map((c) => {
      const o = {};
      if (!c || typeof c !== "object") return o;
      for (const k of RAW_CHOICE_KEEP) if (c[k] !== undefined) o[k] = c[k];
      const refusal = c.message?.refusal;
      if (refusal) o.message = { refusal };
      return o;
    });
  }
  return JSON.stringify(out);
}

// Slim Turn in place. Returns { "Turn.rawResponse": { rows, before, after },
// "Turn.messages": { rows, before, after } } with sizes in characters.
export function slimSnapshot(snapshot) {
  const report = {};
  const turn = snapshot.find((e) => e.table === "Turn");
  if (!turn) return report;
  if (turn.cols.includes("rawResponse")) {
    const r = { rows: 0, before: 0, after: 0 };
    for (const row of turn.rows) {
      const raw = row.rawResponse;
      if (typeof raw !== "string") continue;
      const slim = slimRawResponse(raw);
      r.before += raw.length;
      r.after += slim?.length ?? 0;
      row.rawResponse = slim;
      r.rows++;
    }
    report["Turn.rawResponse"] = r;
  }
  if (turn.cols.includes("messages")) {
    const r = { rows: 0, before: 0, after: 0 };
    for (const row of turn.rows) {
      if (typeof row.messages !== "string") continue;
      r.before += row.messages.length;
      row.messages = null;
      r.rows++;
    }
    report["Turn.messages"] = r;
  }
  return report;
}

// Insert batches are capped by size as well as by row count. 200 rows of Turn
// at up to 7.8 MB each would be one request of hundreds of megabytes.
const BATCH_MAX_CHARS = 4_000_000;
export function chunkRows(rows, cols, { maxRows = INSERT_CHUNK, maxChars = BATCH_MAX_CHARS } = {}) {
  const chunks = [];
  let current = [];
  let chars = 0;
  for (const row of rows) {
    let size = 0;
    for (const c of cols) {
      const v = row[c];
      size += typeof v === "string" ? v.length : 8;
    }
    if (current.length > 0 && (current.length >= maxRows || chars + size > maxChars)) {
      chunks.push(current);
      current = [];
      chars = 0;
    }
    current.push(row);
    chars += size;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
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

  const sourcePath = path.isAbsolute(args.source)
    ? args.source
    : path.join(FRONTEND_DIR, args.source);
  const sourceUrl = `file:${sourcePath}`;

  // --target-file: publish into a local SQLite file instead of Turso, to
  // rehearse exactly what the public site would hold (e.g. run a production
  // build against it). Never the source file, never dev.db.
  let url;
  let authToken;
  if (args.targetFile) {
    const targetPath = path.resolve(FRONTEND_DIR, args.targetFile);
    const forbidden = [path.resolve(sourcePath), path.resolve(FRONTEND_DIR, "dev.db")].map((p) =>
      p.toLowerCase()
    );
    if (forbidden.includes(targetPath.toLowerCase())) {
      console.error(`Refusing to publish into ${targetPath}: that is the source / authoring DB.`);
      process.exit(1);
    }
    url = `file:${targetPath}`;
  } else {
    ({ url, authToken } = resolveTarget());
  }

  console.log(`Source: ${sourceUrl}`);
  console.log(`Target: ${url}${args.dryRun ? "  (dry run)" : ""}`);

  const source = createClient({ url: sourceUrl });
  // Not opened on a dry run: opening a file: URL creates the file.
  const target = args.dryRun ? null : createClient(authToken ? { url, authToken } : { url });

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

  // Under --all only the visibility checks are skipped; keepPrivate and empty
  // challenges are still withheld. See filterSnapshot.
  const excluded = filterSnapshot(snapshot, { all: args.all });
  // Always, including under --all. See scrubSnapshot and slimSnapshot.
  const scrubbed = scrubSnapshot(snapshot);
  const slimmed = slimSnapshot(snapshot);

  console.log(
    `\nSnapshot to publish:${
      args.all ? "  (--all: visibility skipped; keepPrivate and empty challenges still withheld)" : ""
    }`
  );
  for (const { table, rows } of snapshot) {
    const ex = excluded[table]
      ? `  (${excluded[table]} row${excluded[table] === 1 ? "" : "s"} withheld)`
      : "";
    console.log(`  ${table.padEnd(20)} ${rows.length} rows${ex}`);
  }
  for (const [where, n] of Object.entries(scrubbed)) {
    console.log(`  ${"".padEnd(20)} ${where} blanked on ${n} row${n === 1 ? "" : "s"}`);
  }
  const mb = (chars) => (chars / 1048576).toFixed(1);
  for (const [where, r] of Object.entries(slimmed)) {
    console.log(
      `  ${"".padEnd(20)} ${where}: slimmed on ${r.rows} rows, ${mb(r.before)} -> ${mb(r.after)} MB`
    );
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

    for (const chunk of chunkRows(rows, cols)) {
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
