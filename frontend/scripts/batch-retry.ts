// The columns a batch plan still hasn't got — as a plan you can run.
//
//   pnpm batch-retry batch-plans/my-plan.json              # write the retry plan, print it
//   pnpm batch-retry batch-plans/my-plan.json --run        # write it and run it
//   pnpm batch-retry batch-plans/my-plan.json --run --retries 3
//   pnpm batch-retry batch-plans/my-plan.json --sync --run   # give up on the batch API, rerun now
//
// ─── Why this exists ───────────────────────────────────────────────────────
//
// `extendSession` already does the right thing per item: it adds the models the
// round is missing and re-attempts a model whose only run FAILED, because that
// is a repair (see docs/design/20260814_BATCH_RUNS.md §5). So the obvious way to pick up a
// half-finished plan is to run the same file again.
//
// That does not work, and the reason is worth stating because it looks like it
// should. Naming a model the round already answered is a hard refusal — an
// extend is for models a round is MISSING, and naming one it holds is usually a
// plan that should have been a new round. `--force` downgrades that to a skip,
// but an item where EVERY named model answered then resolves to nothing to add,
// which is itself a resolution error, and one failed item aborts the whole plan
// with nothing run. So on a plan that half-succeeded — exactly the case you want
// to retry — `--force` refuses because of the items that WORKED. Measured on the
// stream-audit plan of 2026-08-27: 5 of 14 items resolved to nothing and the
// run aborted having spent nothing.
//
// The fix is not a new flag on batch-run. Its refusals are load-bearing and each
// one is protecting a real mistake. What was missing is a plan naming only the
// columns still outstanding, and that is a file this script can write.
//
// ─── What it does ──────────────────────────────────────────────────────────
//
// Reads the plan, asks the database which of each item's models has an answer in
// that round (`producedAnswer` in roundStatus.ts — the same predicate batch-run
// refuses on, so the two cannot disagree), and writes a plan holding only the
// rest. Items with nothing outstanding are dropped. Plan- and item-level settings
// are carried across verbatim, so the repair answers under the same budget, rung
// and version pin as the attempt it is repairing.
//
// --sync is the way out of a batch that is taking too long. OpenRouter batches
// cannot be cancelled (the cancel endpoint 404s, DELETE 409s in flight), so the
// queued columns are marked failed here — "abandoned" — which makes them
// outstanding like any other failure, and the retry plan runs synchronously
// (batchApi false, spend cap doubled because sync is full price). The batch
// still finishes at OpenRouter and is still billed; batch-poll only looks at
// queued rows, so that late answer is not collected.
//
// The retry plan is a separate FILE on purpose: ledgers are keyed by plan path
// (`data/batch-runs/<plan>.json`), so writing one leaves the original plan's
// ledger intact instead of overwriting the record of what the first pass did.

import "dotenv/config";

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

import { prisma } from "@/lib/db";
import { isInFlight, isQueued, roundColumns } from "./roundStatus";

type PlanItem = {
  challenge?: string;
  rerunSession?: string;
  extendSession?: string;
  add?: string[];
  lineup?: string[] | "preset";
  label?: string;
  [key: string]: unknown;
};

type Plan = {
  name?: string;
  retries?: number;
  items: PlanItem[];
  [key: string]: unknown;
};

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function parseArgs(argv: string[]) {
  const args = argv.filter((a) => a !== "--");
  const opts = {
    planPath: "",
    run: false,
    includeInFlight: false,
    out: null as string | null,
    retries: null as number | null,
    sync: false,
  };
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === "--run") opts.run = true;
    else if (a === "--include-in-flight") opts.includeInFlight = true;
    else if (a === "--sync") opts.sync = true;
    else if (a === "--out") opts.out = args[++i] ?? null;
    else if (a === "--retries") opts.retries = Number(args[++i]);
    else if (a.startsWith("--")) fail(`unknown flag: ${a}`);
    else if (!opts.planPath) opts.planPath = a;
    else fail(`unexpected argument: ${a}`);
  }
  if (!opts.planPath) {
    fail(
      "usage: pnpm batch-retry <plan.json> [--run] [--sync] [--retries N] [--out <path>] [--include-in-flight]"
    );
  }
  if (opts.retries !== null && (!Number.isInteger(opts.retries) || opts.retries < 0)) {
    fail(`--retries must be a non-negative whole number, got: ${args[args.indexOf("--retries") + 1]}`);
  }
  return opts;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** One line of error, short enough to sit in a table. */
function briefly(message: string | null): string {
  if (!message) return "";
  return message.replace(/\s+/g, " ").trim().slice(0, 58);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const planPath = path.resolve(opts.planPath);
  if (!fs.existsSync(planPath)) fail(`no such plan: ${opts.planPath}`);

  let plan: Plan;
  try {
    plan = JSON.parse(fs.readFileSync(planPath, "utf8"));
  } catch (e) {
    return fail(`${opts.planPath} is not valid JSON: ${e instanceof Error ? e.message : e}`);
  }
  if (!Array.isArray(plan.items)) fail(`${opts.planPath} has no "items" array`);

  const retryItems: PlanItem[] = [];
  const notRetryable: string[] = [];
  const rows: string[][] = [];
  const inFlight: string[] = [];
  const queued: string[] = [];
  const abandon: { session: string; model: string; line: string }[] = [];
  let answeredCount = 0;

  for (const [index, item] of plan.items.entries()) {
    const position = String(index + 1).padStart(2);
    const label = item.label ?? item.extendSession ?? item.challenge ?? `item ${index + 1}`;

    // Only an extend can be narrowed to "the columns still missing". A fresh
    // round has no session to inspect, and a rerun deliberately re-runs models
    // that already answered — narrowing either would change what it means.
    if (!item.extendSession) {
      notRetryable.push(
        `  ${position}. ${label} — ${item.rerunSession ? "a rerun" : "a new round"}, not an extend; ` +
          `run it from the original plan if you want it again`
      );
      continue;
    }
    if (!item.add) {
      notRetryable.push(
        `  ${position}. ${label} — no "add" list, so its lineup comes from a saved preset; ` +
          `name the models explicitly to make it retryable`
      );
      continue;
    }

    const columns = await roundColumns(item.extendSession);
    const byModel = new Map(columns.map((c) => [c.model, c]));
    const unanswered = item.add.filter((m) => !byModel.get(m)?.answered);
    answeredCount += item.add.length - unanswered.length;

    // A queued column is already bought and lands via pnpm batch-poll; retrying
    // it pays twice for one answer. It is never outstanding, whatever the flags.
    const outstanding = unanswered.filter((m) => {
      const col = byModel.get(m);
      if (col && isQueued(col)) {
        if (opts.sync) {
          abandon.push({ session: item.extendSession!, model: m, line: `  ${position}. ${label} — ${m}` });
          return true;
        }
        queued.push(`  ${position}. ${label} — ${m}`);
        return false;
      }
      if (col && isInFlight(col)) {
        inFlight.push(`  ${position}. ${label} — ${m} (${col.latestStatus})`);
        return opts.includeInFlight;
      }
      return true;
    });

    if (outstanding.length === 0) {
      // Not necessarily answered: the unanswered ones may have been held back
      // as queued or in flight, and both are reported on their own below.
      rows.push([position, label, "—", unanswered.length === 0 ? "all answered" : "nothing to retry"]);
      continue;
    }

    for (const model of outstanding) {
      const col = byModel.get(model);
      const why = !col
        ? "never attempted"
        : isQueued(col)
          ? "queued on the batch API, abandoning"
          : `${plural(col.statuses.length, "attempt")}: ${briefly(col.lastError) || col.statuses.join(", ")}`;
      rows.push([position, label, model, why]);
    }
    retryItems.push({ ...item, add: outstanding });
  }

  if (notRetryable.length) {
    console.log(`\nNot retryable by this script (${notRetryable.length}):`);
    for (const line of notRetryable) console.log(line);
  }

  if (rows.length) {
    const widths = [0, 1, 2, 3].map((i) => Math.max(...rows.map((r) => r[i]!.length)));
    console.log(`\n${plan.name ?? path.basename(planPath)}\n`);
    for (const r of rows) {
      console.log(`  ${r[0]}. ${r[1]!.padEnd(widths[1]!)}  ${r[2]!.padEnd(widths[2]!)}  ${r[3]}`);
    }
  }

  if (queued.length) {
    console.log(
      `
${plural(queued.length, "column")} sitting on the OpenRouter Batch API — left out, ` +
        `they are already paid for and land with \`pnpm batch-poll\`:`
    );
    for (const line of queued) console.log(line);
  }

  // The failure this prevents: generate a plan while the batch is still going,
  // and a column that finishes in between turns the file stale — batch-run then
  // refuses the whole thing because that model has since answered. Measured on
  // the stream-audit plan of 2026-08-27, on the one item that was mid-flight.
  if (inFlight.length && !opts.includeInFlight) {
    console.log(`
${plural(inFlight.length, "column")} still in flight:`);
    for (const line of inFlight) console.log(line);
    fail(
      `
Refusing to write a retry plan while the batch is still running — a column that lands
` +
        `between writing this file and running it makes the plan stale, and batch-run then refuses
` +
        `the whole thing. Wait for the batch to finish and run this again.

` +
        `  --include-in-flight retries them anyway, which is right only for runs left stranded by a
` +
        `  process that died. batch-run's own sweep fails those off after an hour.`
    );
  }

  const outstandingCount = retryItems.reduce((n, i) => n + (i.add?.length ?? 0), 0);
  console.log(
    `\n${plural(answeredCount, "column")} already answered, ` +
      `${plural(outstandingCount, "column")} outstanding across ${plural(retryItems.length, "item")}.`
  );

  if (retryItems.length === 0) {
    console.log(
      queued.length
        ? `\nNothing to retry yet. To stop waiting on the queued columns and rerun them now at ` +
            `full price:\n\n  pnpm batch-retry ${opts.planPath.replace(/\\/g, "/")} --sync --run\n`
        : "\nNothing to retry — every column this plan names has an answer."
    );
    return;
  }

  if (abandon.length) {
    let marked = 0;
    for (const a of abandon) {
      const runs = await prisma.run.findMany({
        where: { arenaSessionId: a.session, model: a.model, status: "queued" },
        select: { id: true, batchId: true },
      });
      for (const run of runs) {
        await prisma.run.update({
          where: { id: run.id },
          data: {
            status: "failed",
            completedAt: new Date(),
            errorMessage:
              `Abandoned on the batch API (${run.batchId ?? "no batch id"}) by batch-retry --sync, ` +
              `to rerun synchronously. The batch still completes and is billed at OpenRouter; ` +
              `its answer is not collected.`,
          },
        });
        marked += 1;
      }
    }
    console.log(`
Abandoned ${plural(marked, "queued column")} (now failed, rerun synchronously):`);
    for (const a of abandon) console.log(a.line);
  }

  const dir = path.dirname(planPath);
  const base = path.basename(planPath, ".json");
  const outPath = opts.out
    ? path.resolve(opts.out)
    : path.join(dir, `${base}-retry${opts.sync ? "-sync" : ""}.json`);

  const retryPlan: Plan = {
    ...plan,
    name: `${plan.name ?? base} — retry${opts.sync ? " (sync)" : ""}`,
    ...(opts.retries !== null ? { retries: opts.retries } : {}),
    items: opts.sync ? retryItems.map((i) => ({ ...i, batchApi: false })) : retryItems,
  };
  if (opts.sync) {
    retryPlan.batchApi = false;
    // The cap was sized for half-price batch columns.
    if (typeof plan.maxSpendUsd === "number") retryPlan.maxSpendUsd = plan.maxSpendUsd * 2;
  }
  // The provenance of a generated file, carried inside it.
  retryPlan.__comment_retry =
    `Generated by pnpm batch-retry from ${path.basename(planPath)} on ${new Date().toISOString()}. ` +
    `Holds only the columns that had no answer at that moment — regenerate rather than edit, ` +
    `because a column that has landed since would be paid for a second time.`;

  fs.writeFileSync(outPath, JSON.stringify(retryPlan, null, 2) + "\n", "utf8");
  const rel = path.relative(process.cwd(), outPath).replace(/\\/g, "/");
  console.log(`\nWrote ${rel}`);

  if (!opts.run) {
    console.log(`\n  pnpm batch-run ${rel}\n`);
    return;
  }

  console.log(`\nRunning it.\n`);
  await prisma.$disconnect();
  const result = spawnSync("pnpm", ["batch-run", rel], {
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  process.exitCode = result.status ?? 1;
}

main()
  .catch((err) => {
    console.error("\nbatch-retry failed:", err instanceof Error ? err.message : err);
    if (err instanceof Error && err.stack) console.error(err.stack);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });
