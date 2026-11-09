// Ask a running batch-run to stop, without killing it.
//
//   pnpm batch-stop batch-plans/example.json
//
// Writes a stop file next to the plan's ledger. batch-run checks for it during
// the countdown before each item and stops there. A request that is already in
// flight is left to finish: OpenRouter cannot cancel it, so it is billed either
// way, and waiting is what keeps the answer. --resume continues afterward.
//
// This is the way for a script or an agent to stop a run. Killing the process
// (TaskStop, Stop-Process) pays for the in-flight request and throws it away.

import fs from "node:fs";
import path from "node:path";

const planPath = process.argv.slice(2).find((a) => a !== "--");
if (!planPath) {
  console.error("usage: pnpm batch-stop <plan.json>");
  process.exit(2);
}

// Same path rule as stopFilePathFor() in batch-run.ts. Not imported, because
// importing batch-run.ts would run it.
const base = path.basename(planPath).replace(/\.json$/i, "");
const file = path.join(process.cwd(), "data", "batch-runs", `${base}.stop`);
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, `stop requested ${new Date().toISOString()}\n`, "utf8");

console.log(`stop file written: ${file}`);
console.log("batch-run stops at its next break. A request already in flight finishes first.");
