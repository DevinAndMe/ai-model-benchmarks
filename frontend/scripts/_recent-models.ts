import path from "node:path";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";

async function main() {
  const dbUrl = process.env.DATABASE_URL ?? `file:${path.join(__dirname, "..", "dev.db")}`;
  const prisma = new PrismaClient({ adapter: new PrismaLibSql({ url: dbUrl }) });

  const now = new Date();
  const cutoff = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);

  const rows = await prisma.openRouterModel.findMany({
    where: { openrouterCreatedAt: { gte: cutoff } },
    orderBy: [{ openrouterCreatedAt: "desc" }],
  });

  console.log(
    `Models with an OpenRouter creation date in the last 14 days ` +
      `(since ${cutoff.toISOString().slice(0, 10)}):\n`
  );

  if (rows.length === 0) {
    console.log("  (none)");
  } else {
    for (const m of rows) {
      let out: string[] = [];
      try {
        out = JSON.parse(m.outputModalities);
      } catch {
        /* ignore */
      }
      const day = m.openrouterCreatedAt.toISOString().slice(0, 10);
      const flag = m.availableOnOpenRouter ? "" : " [retired]";
      const grp = m.group ? ` (${m.group})` : "";
      console.log(`  ${day}  ${m.name}${grp}${flag}`);
      console.log(`             ${m.id}  ·  out: ${out.join(", ") || "—"}`);
    }
  }
  console.log(`\n${rows.length} model(s).`);

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
