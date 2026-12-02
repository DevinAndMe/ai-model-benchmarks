import { PrismaClient } from "@/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";

const globalForPrisma = globalThis as unknown as { prisma: InstanceType<typeof PrismaClient> };

function createPrisma() {
  // Default matches DATABASE_URL=file:./dev.db (the real local DB at the
  // frontend root) and prisma.config.ts / seed. For production, point
  // DATABASE_URL at a remote libSQL/Turso DB (libsql://...) and set
  // DATABASE_AUTH_TOKEN — the libSQL adapter handles both transparently.
  const url = process.env.DATABASE_URL ?? "file:./dev.db";
  const authToken = process.env.DATABASE_AUTH_TOKEN;
  const adapter = new PrismaLibSql(authToken ? { url, authToken } : { url });
  const client = new PrismaClient({ adapter });

  // Local SQLite is shared by two writers that do not know about each other:
  // the dev server and whatever script is running (batch-run, create-challenges,
  // the checkers). SQLite's default busy timeout is ZERO, so the second writer
  // does not wait for the first — it fails on the spot.
  //
  // Measured 2026-08-26: with `pnpm dev` up, every write from `pnpm batch-run`
  // returned SQLITE_BUSY, and Prisma's updateMany reported it as "Transaction
  // already closed: A rollback cannot be executed on a committed transaction",
  // which names neither the lock nor the other process. It killed a lineup run
  // in reapOrphans() before a single model was called.
  //
  // The database file is now in WAL mode, which is the main fix — WAL readers
  // and writers no longer block each other, and that was the actual collision
  // (the dev server was only reading). This pragma covers what WAL does not:
  // two genuine writers, where one still has to wait. Five seconds is far
  // longer than any statement here and shorter than anyone's patience.
  //
  // Full writeup, including the lock probe that looks like it clears this and
  // does not: docs/PRISMA_DB_TROUBLESHOOTING.md at the repo root.
  //
  // file: URLs only. Turso serves the remote ones and has no such lock.
  if (url.startsWith("file:")) {
    void client.$executeRawUnsafe("PRAGMA busy_timeout = 5000").catch(() => {
      // A pragma that will not set is not worth failing a process over; the
      // pre-existing behavior was no timeout at all.
    });
  }

  return client;
}

export const prisma = globalForPrisma.prisma ?? createPrisma();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
