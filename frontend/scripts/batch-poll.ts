// Collect the answers to columns that were sent to the OpenRouter Batch API.
//
//   pnpm batch-poll                  # one sweep, then exit
//   pnpm batch-poll --watch          # keep sweeping until nothing is outstanding
//   pnpm batch-poll --watch=180      # ...every 180 seconds (default 300)
//   pnpm batch-poll --verbose        # keep the per-run devLog trace
//
// ─── What this is ───────────────────────────────────────────────────────────
//
// `pnpm batch-run --batch-api` sends a round's expensive columns to an endpoint
// that answers within 24 hours at half price, and exits without waiting. This is
// the other half: it finds those columns, collects whatever has landed, and
// finishes the runs through the same persistence the synchronous path uses.
//
// Round Reviews ride along. A review whose judge went to the batch endpoint is
// `SessionReview.status: "queued"` and is collected by the same sweep, for the
// same reason: it is a request with a `custom_id` and a 24-hour window, and the
// process that submitted it is long gone. The Arena panel also collects on its
// own poll (GET /api/reviews), so a review usually lands without this script
// being run at all — this is what catches the ones fired and then walked away
// from.
//
// It takes no arguments and holds no state of its own, which is the point. What
// is outstanding is a QUERY — `status: "queued"` — not a file that has to be
// kept in step with reality, and each request was submitted with `custom_id` set
// to the id of the run it answers, so a result addresses its own row. Run it
// whenever, twice if you like: settling is idempotent, and a run that is no
// longer queued is left exactly as it is.
//
// The 24-hour window means the machine that submitted a batch is usually not the
// one that collects it. That is fine and expected — nothing about a queued run
// depends on the submitting process still being alive, which is precisely why
// batch-run does not sit and wait.

import "dotenv/config";

import { prisma } from "@/lib/db";
import { settleRunFromBatch } from "@/lib/runExecution";
import { collectQueuedReviews } from "@/lib/roundReviewRun";
import {
  fetchBatch,
  isTerminal,
  batchPricing,
  batchCostFromTokens,
  type BatchResultItem,
} from "@/lib/openrouterBatch";

// ─── CLI ────────────────────────────────────────────────────────────────────

type Options = { watch: boolean; intervalSec: number; verbose: boolean };

function parseArgs(argv: string[]): Options {
  const flags = argv.filter((a) => a.startsWith("--"));
  const watchFlag = flags.find((f) => f === "--watch" || f.startsWith("--watch="));
  const interval = watchFlag?.includes("=") ? Number(watchFlag.split("=")[1]) : 300;

  if (watchFlag && (!Number.isFinite(interval) || interval < 30)) {
    console.error("--watch interval must be at least 30 seconds");
    process.exit(2);
  }

  return {
    watch: Boolean(watchFlag),
    intervalSec: interval,
    verbose: flags.includes("--verbose"),
  };
}

// ─── Output helpers (same conventions as batch-run) ─────────────────────────

function money(usd: number): string {
  if (usd === 0) return "$0";
  if (usd >= 1) return `$${usd.toFixed(2)}`;
  if (usd >= 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(6)}`;
}

function plural(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

// A queued run whose submission never completed. `prepareRunForBatch` writes the
// row, then submits, then records the batch id — so a process killed in that
// window leaves a run nothing will ever answer. The orphan sweep in batch-run
// deliberately does not touch "queued" (a run legitimately waiting out a 24-hour
// window must survive it), which makes this the only thing that will ever notice
// them.
const UNSUBMITTED_AFTER_MS = 60 * 60 * 1000;

async function reapUnsubmitted(): Promise<number> {
  const cutoff = new Date(Date.now() - UNSUBMITTED_AFTER_MS);
  const { count } = await prisma.run.updateMany({
    where: { status: "queued", batchId: null, startedAt: { lt: cutoff } },
    data: {
      status: "failed",
      completedAt: new Date(),
      errorMessage:
        "Queued for the batch API but never submitted — the process exited between " +
        "creating the run and sending the batch.",
    },
  });
  return count;
}

type SweepResult = { outstanding: number; settled: number; failed: number; costUsd: number };

/**
 * Collect any Round Reviews waiting on a batch.
 *
 * Reported separately from columns and deliberately not folded into the column
 * counts: a review is not a run, it never appears in a leaderboard, and mixing
 * the two would make "3 settled" mean two different things in one line.
 */
async function sweepReviews(): Promise<{ outstanding: number; settled: number }> {
  const outcomes = await collectQueuedReviews("batch-poll");
  if (outcomes.length === 0) return { outstanding: 0, settled: 0 };

  console.log(`
${plural(outcomes.length, "round review")} outstanding`);
  let settled = 0;
  let outstanding = 0;
  for (const o of outcomes) {
    if (o.state === "waiting") {
      outstanding += 1;
      console.log(`  ⏳ review ${o.reviewId}  ${o.detail}`);
    } else if (o.state === "settled") {
      settled += 1;
      console.log(`  ✓ review ${o.reviewId}  ${o.detail}`);
    } else {
      console.log(`  ✗ review ${o.reviewId}  ${o.detail}`);
    }
  }
  return { outstanding, settled };
}

async function sweep(): Promise<SweepResult> {
  const reviews = await sweepReviews();
  const orphans = await reapUnsubmitted();
  if (orphans > 0) {
    console.log(`swept ${plural(orphans, "run")} queued but never submitted`);
  }

  const queued = await prisma.run.findMany({
    where: { status: "queued", batchId: { not: null } },
    select: {
      id: true,
      model: true,
      batchId: true,
      arenaSessionId: true,
      challenge: {
        select: { slug: true, defaultMaxTokens: true, benchmark: { select: { slug: true } } },
      },
    },
  });

  if (queued.length === 0) {
    if (reviews.outstanding === 0 && reviews.settled === 0) console.log("nothing outstanding.");
    // Reviews still waiting keep --watch alive: the whole point of the flag is
    // "tell me when the outstanding thing lands", and a review is one.
    return { outstanding: reviews.outstanding, settled: 0, failed: 0, costUsd: 0 };
  }

  const byBatch = new Map<string, typeof queued>();
  for (const run of queued) {
    const list = byBatch.get(run.batchId!) ?? [];
    list.push(run);
    byBatch.set(run.batchId!, list);
  }

  console.log(
    `${plural(queued.length, "column")} outstanding across ${plural(byBatch.size, "batch")}\n`
  );

  const pricing = await batchPricing([...new Set(queued.map((r) => r.model))]);
  const touchedSessions = new Map<string, { benchmark: string; challenge: string }>();
  let settled = 0;
  let failed = 0;
  let costUsd = 0;
  let outstanding = 0;

  for (const [batchId, runs] of byBatch) {
    let state;
    try {
      state = await fetchBatch(batchId);
    } catch (err) {
      // A batch we cannot reach is not a batch we can conclude anything about.
      // Leave its runs queued and try again next sweep — the alternative is
      // failing rows over a network blip and losing answers already paid for.
      console.log(
        `  ${batchId}  could not be fetched (${err instanceof Error ? err.message : String(err)}) — left queued`
      );
      outstanding += runs.length;
      continue;
    }

    const label = `${batchId}  ${runs[0].model}`;

    if (!isTerminal(state.status)) {
      const { total, completed, failed: f } = state.requestCounts;
      console.log(
        `  ⏳ ${label}\n     ${state.status} · ${completed}/${total} done${f ? ` · ${f} failed` : ""}`
      );
      outstanding += runs.length;
      continue;
    }

    if (state.status !== "completed") {
      // failed / expired / cancelled: results are null and never will not be.
      const message = `Batch ${state.status}${
        state.error ? ` — ${JSON.stringify(state.error).slice(0, 200)}` : ""
      }`;
      await prisma.run.updateMany({
        where: { id: { in: runs.map((r) => r.id) } },
        data: { status: "failed", completedAt: new Date(), errorMessage: message },
      });
      console.log(`  ✗ ${label}\n     ${message} — ${plural(runs.length, "column")} marked failed`);
      failed += runs.length;
      continue;
    }

    const results = new Map<string, BatchResultItem>(
      (state.results ?? []).map((r) => [r.custom_id, r])
    );

    console.log(`  ✓ ${label}  completed`);

    for (const run of runs) {
      const item = results.get(run.id);
      if (!item) {
        // A completed batch that does not mention one of its own requests. Do
        // not fail the run over it — the batch is terminal, so nothing more is
        // coming, but a silently dropped request is a fact worth surfacing
        // rather than laundering into a generic failure.
        console.log(`     ! ${run.model} — no result carried this run's custom_id (${run.id})`);
        await prisma.run.update({
          where: { id: run.id },
          data: {
            status: "failed",
            completedAt: new Date(),
            errorMessage: `Batch ${batchId} completed without returning a result for this request.`,
          },
        });
        failed += 1;
        continue;
      }

      // Only used when the result carries no `usage.cost` of its own. The
      // batch-level total covers every request in the submission, so charging it
      // to one run would be a fabrication — this prices the run off the `:batch`
      // catalog row and the token counts this result actually reported.
      //
      // It used to price the challenge's whole output CEILING, which overstated
      // every such run by however much of its budget the model did not spend.
      // See batchCostFromTokens for the measurement that prompted the change.
      const p = pricing.get(run.model);
      const fallbackCost = ({
        inputTokens,
        outputTokens,
      }: {
        inputTokens: number;
        outputTokens: number;
      }) => (p ? batchCostFromTokens(p, inputTokens, outputTokens) : 0);

      const outcome = await settleRunFromBatch({ runId: run.id, item, fallbackCost });
      if (!outcome) continue;

      if (run.arenaSessionId) {
        touchedSessions.set(run.arenaSessionId, {
          benchmark: run.challenge.benchmark.slug,
          challenge: run.challenge.slug,
        });
      }

      if (outcome.ok) {
        settled += 1;
        costUsd += outcome.costUsd;
        // Response length, not just "done": a batched reasoning model can burn
        // its whole ceiling and return nothing, exactly as it can synchronously,
        // and the ledger's "done" says only that the call came back.
        console.log(
          `     ✓ ${run.model.padEnd(34)} ${money(outcome.costUsd)}  ${outcome.responseChars} chars` +
            (outcome.responseChars === 0 ? "  ← empty answer, open the round" : "")
        );
      } else {
        failed += 1;
        console.log(`     ✗ ${run.model.padEnd(34)} ${outcome.error}`);
      }
    }

    if (state.usage?.cost !== undefined) {
      console.log(`     batch total as billed: ${money(state.usage.cost)}`);
    }
  }

  if (touchedSessions.size) {
    console.log("\nrounds that just gained columns:");
    for (const [sessionId, where] of touchedSessions) {
      console.log(
        `  /benchmarks/${where.benchmark}/challenges/${where.challenge}/arena?session=${sessionId}`
      );
    }
  }

  return { outstanding: outstanding + reviews.outstanding, settled, failed, costUsd };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.verbose) process.env.DEVLOG_QUIET = "1";

  for (;;) {
    const stamp = new Date().toLocaleTimeString();
    console.log(`\n─── batch-poll ${stamp} ───\n`);

    const result = await sweep();

    if (result.settled || result.failed) {
      console.log(
        `\n${plural(result.settled, "column")} settled${
          result.failed ? `, ${result.failed} failed` : ""
        } · ${money(result.costUsd)}`
      );
      console.log(
        "New runs are private until published — curate them at /publish, then `pnpm db:publish-snapshot`."
      );
    }

    if (!opts.watch) break;
    if (result.outstanding === 0) {
      console.log("\nnothing left outstanding — stopping.");
      break;
    }

    console.log(`\nnext sweep in ${opts.intervalSec}s (Ctrl-C to stop; nothing is lost)`);
    await new Promise((resolve) => setTimeout(resolve, opts.intervalSec * 1000));
  }
}

main()
  .catch((err) => {
    console.error("\nbatch-poll failed:", err instanceof Error ? err.message : err);
    if (err instanceof Error && err.stack) console.error(err.stack);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
