// pnpm run-recover [--dry-run]
//
// Commits paid answers that are on disk in data/run-spool/ but not in the
// database (the database write failed after the model answered). See
// src/lib/runSpool.ts. batch-run runs the same recovery when it starts.

import { recoverSpool } from "@/lib/runRecover";
import { RUN_SPOOL_DIR } from "@/lib/runSpool";

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  console.log(`run-recover${dryRun ? " (dry run)" : ""}: ${RUN_SPOOL_DIR}`);
  const outcomes = await recoverSpool({ dryRun });
  if (outcomes.length === 0) console.log("  nothing left over");
  const failed = outcomes.filter((o) => o.action === "failed").length;
  console.log(`${outcomes.length} file(s), ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
