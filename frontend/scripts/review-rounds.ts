// Fire a Round Review on every round in a list, then follow them until the decks land.
//
//   pnpm review-rounds review-plans/my-plan.json                     # fire what is not fired yet
//   pnpm review-rounds review-plans/my-plan.json --dry-run           # who is in each round, nothing fired
//   pnpm review-rounds review-plans/my-plan.json --status            # collect queued decks, print links
//   pnpm review-rounds review-plans/my-plan.json --rerun-queued-sync # give up on the batch, fire sync
//   pnpm review-rounds review-plans/my-plan.json --sync              # fire at full price, skip the batch
//
// ─── Plan file ─────────────────────────────────────────────────────────────
//
//   {
//     "name": "…",
//     "transport": "batch",                  // "batch" | "sync" | omitted (decideReviewTransport picks)
//     "judgeModel": "openai/gpt-6.1-terra-pro",    // optional; default is the challenge/benchmark judge
//     "reasoningEffort": null,               // optional
//     "focusModels": ["openai/gpt-6.1-terra", …],  // judge only these (lib/reviewFocus.ts)
//     "rounds": [{ "label": "umbrella", "session": "8d40774d-…" }, …]
//   }
//
// ─── What it does ──────────────────────────────────────────────────────────
//
// Each firing goes through fireReview() — the body of POST /api/reviews — so no
// dev server is needed and a review fired here is built exactly like one fired
// from the Arena panel. The review ids it fires are kept in a ledger,
// data/review-runs/<plan>.json, so re-running the command fires only rounds that
// have no review from this plan yet (or whose last one failed).
//
// A round where one of the focus models still has a column queued on the batch
// API is held back: judging it now would leave that model out of the deck. Pass
// --force to fire anyway.
//
// --rerun-queued-sync is the way out of a slow batch. OpenRouter batches cannot
// be cancelled (the cancel endpoint 404s), so the queued review is left as it is:
// it is paid for either way and still lands in the round's "Past reviews" list.
// The new sync review is newer, so it is the one the Arena panel shows.

import "dotenv/config";

import fs from "node:fs";
import path from "node:path";

import { prisma } from "@/lib/db";
import { fireReview } from "@/lib/fireReview";
import { collectQueuedReview } from "@/lib/roundReviewRun";
import { safeParseJson } from "@/lib/roundReview";

const BASE_URL = process.env.REVIEW_BASE_URL ?? "http://localhost:3058";

type Round = { label?: string; session: string };

type Plan = {
  name?: string;
  transport?: "sync" | "batch" | null;
  judgeModel?: string;
  reasoningEffort?: string | null;
  focusModels?: string[];
  rounds: Round[];
};

type LedgerEntry = { reviewId: string; transport: string; firedAt: string };
type Ledger = Record<string, LedgerEntry[]>;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function parseArgs(argv: string[]) {
  const opts = {
    planPath: "",
    dryRun: false,
    status: false,
    rerunQueuedSync: false,
    sync: false,
    force: false,
    verbose: false,
  };
  for (const a of argv.filter((x) => x !== "--")) {
    if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--status") opts.status = true;
    else if (a === "--rerun-queued-sync") opts.rerunQueuedSync = true;
    else if (a === "--sync") opts.sync = true;
    else if (a === "--force") opts.force = true;
    else if (a === "--verbose") opts.verbose = true;
    else if (a.startsWith("--")) fail(`unknown flag: ${a}`);
    else if (!opts.planPath) opts.planPath = a;
    else fail(`unexpected argument: ${a}`);
  }
  if (!opts.planPath) {
    fail(
      "usage: pnpm review-rounds <plan.json> [--dry-run | --status | --rerun-queued-sync] [--sync] [--force]"
    );
  }
  return opts;
}

function money(usd: number): string {
  if (usd === 0) return "$0";
  if (usd >= 1) return `$${usd.toFixed(2)}`;
  return `$${usd.toFixed(4)}`;
}

const short = (model: string) => model.split("/").pop()!;

function ledgerPath(planPath: string): string {
  return path.resolve("data/review-runs", `${path.basename(planPath, ".json")}.json`);
}

function readLedger(file: string): Ledger {
  if (!fs.existsSync(file)) return {};
  return JSON.parse(fs.readFileSync(file, "utf8")) as Ledger;
}

function writeLedger(file: string, ledger: Ledger) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(ledger, null, 2) + "\n", "utf8");
}

/** Who has an answer in the round, who is still waiting on the batch API, who is missing. */
async function focusCoverage(session: string, focus: string[]) {
  const runs = await prisma.run.findMany({
    where: { arenaSessionId: session, model: { in: focus } },
    select: { model: true, status: true },
  });
  const answered = new Set(runs.filter((r) => r.status === "completed").map((r) => r.model));
  const waiting = new Set(
    runs
      .filter((r) => ["queued", "running", "pending"].includes(r.status) && !answered.has(r.model))
      .map((r) => r.model)
  );
  const absent = focus.filter((m) => !answered.has(m) && !waiting.has(m));
  return { answered, waiting: [...waiting], absent };
}

async function roundUrl(session: string): Promise<string> {
  const run = await prisma.run.findFirst({
    where: { arenaSessionId: session },
    select: { challenge: { select: { slug: true, benchmark: { select: { slug: true } } } } },
  });
  if (!run) return "(no runs in this session)";
  return `${BASE_URL}/benchmarks/${run.challenge.benchmark.slug}/challenges/${run.challenge.slug}/arena?session=${session}`;
}

async function modelsJudged(entrantRunIds: string | null): Promise<string[]> {
  const ids = safeParseJson<string[]>(entrantRunIds, []);
  const runs = await prisma.run.findMany({ where: { id: { in: ids } }, select: { model: true } });
  return runs.map((r) => r.model).sort();
}

async function printStatus(plan: Plan, ledger: Ledger) {
  let totalCost = 0;
  const counts: Record<string, number> = {};

  for (const round of plan.rounds) {
    const label = round.label ?? round.session.slice(0, 8);
    const latest = ledger[round.session]?.at(-1);
    if (!latest) {
      console.log(`\n  ${label}  — not fired yet`);
      counts["not fired"] = (counts["not fired"] ?? 0) + 1;
      continue;
    }

    let review = await prisma.sessionReview.findUnique({ where: { id: latest.reviewId } });
    if (review?.status === "queued") {
      const outcome = await collectQueuedReview(review.id, "review-rounds");
      review = await prisma.sessionReview.findUnique({ where: { id: latest.reviewId } });
      if (outcome.state === "waiting") review = review && { ...review, errorMessage: outcome.detail };
    }
    if (!review) {
      console.log(`\n  ${label}  — review ${latest.reviewId} is gone from the database`);
      continue;
    }

    counts[review.status] = (counts[review.status] ?? 0) + 1;
    totalCost += review.costUsd;
    const judged = await modelsJudged(review.entrantRunIds);
    const older = (ledger[round.session]?.length ?? 1) - 1;

    console.log(
      `\n  ${label}  — ${review.status} · ${short(review.judgeModel)} · ${latest.transport}` +
        (review.costUsd ? ` · ${money(review.costUsd)}` : "") +
        (older ? ` · ${older} earlier firing${older === 1 ? "" : "s"} from this plan` : "")
    );
    if (review.status === "queued" && review.errorMessage) console.log(`     ${review.errorMessage}`);
    if (review.status === "failed") console.log(`     ${review.errorMessage ?? "(no error recorded)"}`);
    if (review.hookLine) console.log(`     “${review.hookLine}”`);
    console.log(`     judged: ${judged.map(short).join(", ") || "(none recorded)"}`);
    if (review.status === "completed") console.log(`     deck:   ${BASE_URL}/review/${review.id}`);
    console.log(`     round:  ${await roundUrl(round.session)}`);
  }

  console.log(
    `\n${Object.entries(counts)
      .map(([k, n]) => `${n} ${k}`)
      .join(" · ")}${totalCost ? ` · ${money(totalCost)} so far` : ""}`
  );
  if (counts.queued) {
    console.log(
      `Still queued: run --status again later, or --rerun-queued-sync to fire those rounds now at full price.`
    );
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.verbose) process.env.DEVLOG_QUIET = "1";

  const planPath = path.resolve(opts.planPath);
  if (!fs.existsSync(planPath)) fail(`no such plan: ${opts.planPath}`);
  const plan = JSON.parse(fs.readFileSync(planPath, "utf8")) as Plan;
  if (!Array.isArray(plan.rounds) || plan.rounds.length === 0) fail(`${opts.planPath} has no "rounds"`);

  const ledgerFile = ledgerPath(planPath);
  const ledger = readLedger(ledgerFile);
  const focus = plan.focusModels ?? [];

  console.log(`\n${plan.name ?? path.basename(planPath)} — ${plan.rounds.length} rounds`);
  if (focus.length) console.log(`focus: ${focus.map(short).join(", ")}`);

  if (opts.status) {
    await printStatus(plan, ledger);
    return;
  }

  const transport = opts.sync || opts.rerunQueuedSync ? "sync" : (plan.transport ?? null);
  let fired = 0;

  for (const round of plan.rounds) {
    const label = round.label ?? round.session.slice(0, 8);
    const history = ledger[round.session] ?? [];
    const latest = history.at(-1);
    const latestRow = latest
      ? await prisma.sessionReview.findUnique({
          where: { id: latest.reviewId },
          select: { status: true },
        })
      : null;

    if (opts.rerunQueuedSync) {
      if (latestRow?.status !== "queued") continue;
    } else if (latestRow && latestRow.status !== "failed") {
      console.log(`  ${label}  — already ${latestRow.status} (${latest!.reviewId}), skipped`);
      continue;
    }

    if (focus.length) {
      const { answered, waiting, absent } = await focusCoverage(round.session, focus);
      const coverage =
        `${answered.size}/${focus.length} in this round` +
        (absent.length ? ` · not here: ${absent.map(short).join(", ")} (earlier rounds are searched)` : "");
      if (waiting.length && !opts.force) {
        console.log(
          `  ${label}  — held back: ${waiting.map(short).join(", ")} not answered yet ` +
            `(queued on the batch API or still running), --force to judge without ` +
            `${waiting.length === 1 ? "it" : "them"}`
        );
        continue;
      }
      if (opts.dryRun) {
        console.log(`  ${label}  — would fire (${transport ?? "auto"}) · ${coverage}`);
        continue;
      }
      console.log(`  ${label}  — firing (${transport ?? "auto"}) · ${coverage}`);
    } else if (opts.dryRun) {
      console.log(`  ${label}  — would fire (${transport ?? "auto"}), every answer in the round`);
      continue;
    } else {
      console.log(`  ${label}  — firing (${transport ?? "auto"})`);
    }

    const started = Date.now();
    const { status, body } = await fireReview({
      arenaSessionId: round.session,
      ...(plan.judgeModel ? { judgeModel: plan.judgeModel } : {}),
      ...(plan.reasoningEffort !== undefined ? { reasoningEffort: plan.reasoningEffort } : {}),
      ...(focus.length ? { focusModels: focus } : {}),
      ...(transport ? { transport } : {}),
    });
    const row = body as {
      id?: string;
      status?: string;
      error?: string;
      errorMessage?: string;
      costUsd?: number;
      batchId?: string;
      entrantRunIds?: string;
    };

    if (!row.id) {
      console.log(`     ✗ ${status} ${row.error ?? JSON.stringify(body).slice(0, 200)}`);
      continue;
    }

    history.push({
      reviewId: row.id,
      transport: row.status === "queued" ? `batch ${row.batchId ?? ""}`.trim() : "sync",
      firedAt: new Date().toISOString(),
    });
    ledger[round.session] = history;
    writeLedger(ledgerFile, ledger);
    fired += 1;

    const judged = await modelsJudged(row.entrantRunIds ?? null);
    const secs = Math.round((Date.now() - started) / 1000);
    if (row.status === "queued") {
      console.log(`     ⏳ queued on the batch API · review ${row.id}`);
    } else if (row.status === "completed") {
      console.log(`     ✓ ${money(row.costUsd ?? 0)} · ${secs}s · ${BASE_URL}/review/${row.id}`);
    } else {
      console.log(`     ✗ ${row.status} · ${row.errorMessage ?? ""} · review ${row.id}`);
    }
    console.log(`     judged: ${judged.map(short).join(", ")}`);
  }

  if (opts.dryRun) {
    console.log("\n--dry-run: nothing was fired.");
    return;
  }
  console.log(`\n${fired} fired · ledger ${path.relative(process.cwd(), ledgerFile).replace(/\\/g, "/")}`);
  console.log(`Follow them with: pnpm review-rounds ${opts.planPath} --status`);
}

main()
  .catch((err) => {
    console.error("\nreview-rounds failed:", err instanceof Error ? err.message : err);
    if (err instanceof Error && err.stack) console.error(err.stack);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
