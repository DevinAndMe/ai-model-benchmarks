// Does dev.db hold a text value that is not valid UTF-8?
//
//   pnpm check-db-utf8            # report only
//   pnpm check-db-utf8 -- --fix   # rewrite the offenders, reading them as cp1252
//
// Why this exists: the libSQL driver converts every TEXT column it reads into a
// Rust String with an unwrap(). One byte of invalid UTF-8 anywhere in a row the
// page touches is not an error the app can catch — the native layer panics and
// takes the whole Node process with it:
//
//   thread '<unnamed>' panicked at libsql-0.9.30/src/value.rs:237:40:
//   called `Result::unwrap()` on an `Err` value: Utf8Error { valid_up_to: 10, ... }
//
// The dev server dies, the terminal exits 1, and the only clue to which row did
// it is valid_up_to — a byte offset into a string you cannot print.
//
// Where the bad bytes come from: writing non-ASCII text into the DB through a
// Windows shell argument. An em dash typed into `node -e "..."` or a -Command
// string arrives as the cp1252 byte 0x97 instead of the three UTF-8 bytes, and
// SQLite stores whatever it is handed. Prisma and the app never do this; ad-hoc
// repair commands do. Prefer a heredoc or a script file over an argv string for
// anything with a character outside ASCII.
//
// Reads raw bytes by casting each column to BLOB — a plain SELECT would hand
// back an already-mangled JS string and hide what we are looking for.

import { DatabaseSync } from "node:sqlite";
import path from "node:path";

const DB_PATH = path.resolve(process.cwd(), "dev.db");

type Offender = {
  table: string;
  column: string;
  rowid: number;
  validUpTo: number;
  bytes: Buffer;
};

function firstInvalidOffset(bytes: Buffer): number | null {
  const decoded = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  if (!decoded.includes("�")) return null;
  // A model can also just write U+FFFD, and that is valid UTF-8 on the way in
  // and out. Re-encoding a clean string reproduces the input byte for byte, so
  // an identical buffer means the replacement characters were the real text.
  const reencoded = Buffer.from(decoded, "utf-8");
  if (reencoded.equals(bytes)) return null;
  const limit = Math.min(bytes.length, reencoded.length);
  for (let i = 0; i < limit; i += 1) {
    if (bytes[i] !== reencoded[i]) return i;
  }
  return limit;
}

function main() {
  const fix = process.argv.includes("--fix");
  const db = new DatabaseSync(DB_PATH, { readOnly: !fix });

  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all() as { name: string }[];

  const offenders: Offender[] = [];
  let columnsScanned = 0;

  for (const { name: table } of tables) {
    const columns = db.prepare(`PRAGMA table_info("${table}")`).all() as {
      name: string;
      type: string;
    }[];
    for (const column of columns) {
      const type = (column.type ?? "").toUpperCase();
      const isText = type === "" || /CHAR|TEXT|CLOB/.test(type);
      if (!isText) continue;
      columnsScanned += 1;
      const rows = db
        .prepare(
          `SELECT rowid AS rowid, CAST("${column.name}" AS BLOB) AS raw FROM "${table}"
           WHERE typeof("${column.name}") = 'text'`,
        )
        .all() as { rowid: number; raw: Uint8Array }[];
      for (const row of rows) {
        const bytes = Buffer.from(row.raw);
        const validUpTo = firstInvalidOffset(bytes);
        if (validUpTo === null) continue;
        offenders.push({ table, column: column.name, rowid: row.rowid, validUpTo, bytes });
      }
    }
  }

  if (offenders.length === 0) {
    console.log(`No invalid UTF-8. ${columnsScanned} text columns across ${tables.length} tables.`);
    db.close();
    return;
  }

  for (const offender of offenders) {
    const { table, column, rowid, validUpTo, bytes } = offender;
    const window = bytes.subarray(Math.max(0, validUpTo - 20), validUpTo + 20);
    console.log(`${table}.${column} rowid=${rowid} — invalid byte at offset ${validUpTo}`);
    console.log(`  around it: ${JSON.stringify(window.toString("latin1"))}`);
    if (fix) {
      // cp1252 is what a Windows console hands over, and every byte in it maps
      // to some character, so this cannot throw. Check the printed result.
      const repaired = Buffer.from(
        new TextDecoder("windows-1252").decode(bytes),
        "utf-8",
      );
      db.prepare(`UPDATE "${table}" SET "${column}" = CAST(? AS TEXT) WHERE rowid = ?`).run(
        repaired,
        rowid,
      );
      console.log(`  rewritten: ${repaired.toString("utf-8")}`);
    }
  }

  db.close();
  if (!fix) {
    console.log(`\n${offenders.length} value(s). Re-run with --fix to rewrite them as cp1252→UTF-8.`);
    process.exitCode = 1;
  }
}

main();
