// Apply Prisma migrations to a remote libSQL / Turso database.
//
// Why this exists: Prisma 7's `migrate deploy` only understands `file:` SQLite
// URLs — it rejects `libsql://…` and requires `datasource.url`, so it can't
// target Turso directly. This applies the same migration files the CLI uses
// (prisma/migrations/*/migration.sql) over the libSQL HTTP protocol and records
// them in `_prisma_migrations` with the exact same checksum scheme Prisma uses
// (sha256 hex of the migration file), so the remote DB's migration history
// stays consistent and idempotent across runs.
//
// The remote target is read from TURSO_DATABASE_URL / TURSO_AUTH_TOKEN — kept
// deliberately separate from the app's runtime DATABASE_URL (which stays on the
// local dev.db) so these admin scripts can never accidentally target local.
//
// Usage (PowerShell, from frontend/):
//   $env:TURSO_DATABASE_URL="libsql://<db>.turso.io"
//   $env:TURSO_AUTH_TOKEN="<token>"
//   pnpm db:deploy-turso
//
// Importable: other scripts (publish-snapshot) reuse resolveTarget /
// applyMigrations. main() only runs when invoked directly.

import { createClient } from "@libsql/client";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// .env is loaded by Node itself: the package.json scripts pass
// `--env-file-if-exists=.env` (dotenv is not a dependency here, so the old
// `import("dotenv/config")` silently never fired). Vars already exported in the
// shell win over the file. Running these scripts via bare `node` skips .env —
// use the pnpm scripts, or export TURSO_* yourself.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = path.join(__dirname, "..", "prisma", "migrations");

const PRISMA_MIGRATIONS_DDL = `CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    "id"                    TEXT PRIMARY KEY NOT NULL,
    "checksum"              TEXT NOT NULL,
    "finished_at"           DATETIME,
    "migration_name"        TEXT NOT NULL,
    "logs"                  TEXT,
    "rolled_back_at"        DATETIME,
    "started_at"            DATETIME NOT NULL DEFAULT current_timestamp,
    "applied_steps_count"   INTEGER UNSIGNED NOT NULL DEFAULT 0
)`;

export function sha256Hex(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

// Resolve the remote Turso target. Prefers the dedicated TURSO_* vars; falls
// back to DATABASE_URL / DATABASE_AUTH_TOKEN for convenience. Exits if the
// result isn't a usable remote libSQL target.
export function resolveTarget() {
  const url = process.env.TURSO_DATABASE_URL ?? process.env.DATABASE_URL;
  const authToken = process.env.TURSO_AUTH_TOKEN ?? process.env.DATABASE_AUTH_TOKEN;

  if (!url) {
    console.error(
      "Set TURSO_DATABASE_URL (e.g. libsql://<db>.turso.io) and TURSO_AUTH_TOKEN."
    );
    process.exit(1);
  }
  if (!url.startsWith("libsql://")) {
    console.error(
      `Refusing to run against a non-remote target (${url}). ` +
        "TURSO_DATABASE_URL must be a libsql:// URL."
    );
    process.exit(1);
  }
  if (!authToken) {
    console.error("TURSO_AUTH_TOKEN is required for a remote libsql:// URL.");
    process.exit(1);
  }
  return { url, authToken };
}

// Apply any migrations not yet recorded on `db`. Idempotent. Returns the number
// of migrations newly applied.
export async function applyMigrations(db, { log = console.log } = {}) {
  await db.execute(PRISMA_MIGRATIONS_DDL);

  const appliedRes = await db.execute(
    "SELECT migration_name FROM _prisma_migrations WHERE rolled_back_at IS NULL"
  );
  const applied = new Set(appliedRes.rows.map((r) => r.migration_name));

  const dirs = fs
    .readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  let appliedCount = 0;
  for (const name of dirs) {
    const sqlPath = path.join(MIGRATIONS_DIR, name, "migration.sql");
    if (!fs.existsSync(sqlPath)) continue;
    if (applied.has(name)) continue;

    const sqlBuf = fs.readFileSync(sqlPath);
    await db.executeMultiple(sqlBuf.toString("utf8"));

    const now = new Date().toISOString();
    await db.execute({
      sql: `INSERT INTO _prisma_migrations
        (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count)
        VALUES (?, ?, ?, ?, NULL, NULL, ?, 1)`,
      args: [crypto.randomUUID(), sha256Hex(sqlBuf), now, name, now],
    });

    log(`→ applied migration ${name}`);
    appliedCount++;
  }
  return appliedCount;
}

async function main() {
  const { url, authToken } = resolveTarget();
  console.log(`Target: ${url}`);
  const db = createClient({ url, authToken });
  const n = await applyMigrations(db);
  console.log(n === 0 ? "Schema already up to date." : `Applied ${n} migration(s).`);
}

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
