import "dotenv/config";
import path from "node:path";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // Fallback must match src/lib/db.ts (file:./dev.db resolved from the
    // frontend root) so migrate and the app target the SAME file when
    // DATABASE_URL is unset.
    url: process.env["DATABASE_URL"] ?? `file:${path.join(__dirname, "dev.db")}`,
  },
});
