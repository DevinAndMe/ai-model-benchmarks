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
  return new PrismaClient({ adapter });
}

export const prisma = globalForPrisma.prisma ?? createPrisma();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
