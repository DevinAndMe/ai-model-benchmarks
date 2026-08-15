// Is anything still defaulting to last season's models?
//
//   pnpm check-presets              # only what needs a decision
//   pnpm check-presets -- --verbose # every default, current ones too
//   pnpm check-presets -- --strict  # exit 1 when something is stale
//
// The same audit `pnpm db:sync-models` prints at the end of a sync, runnable on
// its own against the catalog already in the DB — for when you want to check
// before recording rather than after syncing. It exits 0 by default even when
// something is stale, because this is a thing you read, and pnpm shouting
// ELIFECYCLE under a report you asked for reads as the report being broken.
//
// It reads, and never writes, the defaults. See presetFreshness.ts for why.

import path from "node:path";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import {
  auditPresets,
  formatPresetAudit,
  judgeSlotsFrom,
  FRESHNESS_SELECT,
  JUDGE_BENCHMARK_SELECT,
  JUDGE_CHALLENGE_SELECT,
  SAVED_PRESET_PATH,
  type FreshnessRow,
} from "./presetFreshness";

async function main() {
  const verbose = process.argv.includes("--verbose");
  const strict = process.argv.includes("--strict");
  const dbUrl = process.env.DATABASE_URL ?? `file:${path.join(__dirname, "..", "dev.db")}`;
  const prisma = new PrismaClient({ adapter: new PrismaLibSql({ url: dbUrl }) });

  const rows = (await prisma.openRouterModel.findMany({
    select: FRESHNESS_SELECT,
  })) as FreshnessRow[];
  const judges = judgeSlotsFrom(
    await prisma.benchmark.findMany({ select: JUDGE_BENCHMARK_SELECT }),
    await prisma.challenge.findMany({ select: JUDGE_CHALLENGE_SELECT })
  );

  const audit = auditPresets(rows, { savedPresetPath: SAVED_PRESET_PATH, judges });
  const report = formatPresetAudit(audit, { verbose });
  console.log(report || "\nDefault models: nothing to decide.\n");

  await prisma.$disconnect();
  process.exit(strict && audit.stale.length > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
