// Apply Prisma migrations to a remote libSQL / Turso database.
//
// Why this exists: Prisma 7's `migrate deploy` only understands `file:` SQLite
// URLs — it rejects `libsql://…` and requires `datasource.url`, so it can't
// target Turso directly. This script applies the same migration files the CLI
// uses (prisma/migrations/*/migration.sql) over the libSQL HTTP protocol and
// records them in `_prisma_migrations` with the exact same checksum scheme
// Prisma uses (sha256 hex of the migration file), so the remote DB's migration
// history stays consistent and idempotent across runs.
//
// Usage (PowerShell):
//   $env:DATABASE_URL="libsql://<db>.turso.io"; $env:DATABASE_AUTH_TOKEN="<token>"; node scripts/migrate-turso.mjs
//
// It only applies migrations not already recorded, so it's safe to re-run.

import { createClient } from "@libsql/client";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Load .env if dotenv happens to be available; env vars passed on the command
// line take precedence and are all this script strictly needs.
try {
  await import("dotenv/config");
} catch {
  /* dotenv not installed — rely on the ambient environment */
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(__dirname, "..", "prisma", "migrations");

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

function sha256Hex(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

async function main() {
  const url = process.env.DATABASE_URL;
  const authToken = process.env.DATABASE_AUTH_TOKEN;

  if (!url) {
    console.error("DATABASE_URL is required (e.g. libsql://<db>.turso.io).");
    process.exit(1);
  }
  if (url.startsWith("libsql://") && !authToken) {
    console.error("DATABASE_AUTH_TOKEN is required for a remote libsql:// URL.");
    process.exit(1);
  }

  const db = createClient(authToken ? { url, authToken } : { url });

  // Mask credentials in log output.
  console.log(`Target: ${url.replace(/\?.*$/, "")}`);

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

    if (applied.has(name)) {
      console.log(`✓ already applied: ${name}`);
      continue;
    }

    const sqlBuf = fs.readFileSync(sqlPath);
    const checksum = sha256Hex(sqlBuf);
    process.stdout.write(`→ applying ${name} ... `);

    try {
      await db.executeMultiple(sqlBuf.toString("utf8"));
    } catch (err) {
      console.log("FAILED");
      console.error(err);
      process.exit(1);
    }

    const now = new Date().toISOString();
    await db.execute({
      sql: `INSERT INTO _prisma_migrations
        (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count)
        VALUES (?, ?, ?, ?, NULL, NULL, ?, 1)`,
      args: [crypto.randomUUID(), checksum, now, name, now],
    });

    console.log("done");
    appliedCount++;
  }

  console.log(
    appliedCount === 0
      ? "Database already up to date."
      : `Applied ${appliedCount} migration(s).`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
