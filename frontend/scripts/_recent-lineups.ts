// What did we run lately, and on what? Both lists paste straight into a batch plan.
//
//   pnpm list-recent-lineups                       # the last 14 days
//   pnpm list-recent-lineups 30                    # the last 30 days
//   pnpm list-recent-lineups -- --limit 20         # top 20 of each list
//   pnpm list-recent-lineups -- --models           # only the models
//   pnpm list-recent-lineups -- --challenges       # only the challenges
//   pnpm list-recent-lineups -- --bare             # only the paste blocks
//   pnpm list-recent-lineups -- --completed-only   # drop columns that only ever failed
//   pnpm list-recent-lineups -- --include-retired  # keep models OpenRouter has dropped
//
// The unit counted is a COLUMN — one model's entry in one round of one challenge,
// not a Run row — because a retried column writes a second Run, and a model that
// needed two attempts did not appear in the lineup twice.
//
// Models are ranked by how many columns they filled, challenges by how many
// columns were run on them (the cumulative model count across every round in the
// window, so a challenge run twice with ten models outranks one run once with
// fifteen). Challenges are listed by slug only; the version a round used is
// deliberately not shown, because the next round takes the current one anyway.
//
// Models OpenRouter has dropped since the run are marked [retired] in the table
// and left out of the paste block — pasting one into a new plan buys a column of
// 404s. --include-retired puts them back.

import path from "node:path";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";

const MODEL_INDENT = " ".repeat(8); // an entry in a plan's "add" / "lineup" array
const CHALLENGE_INDENT = " ".repeat(6); // a key on a plan item

type Column = { model: string; challenge: string; round: string; at: Date; ok: boolean };

// No round count here: a round is one challenge, so a model's rounds and its
// columns are the same number. The challenge count is the one that varies.
type ModelTally = {
  columns: number;
  failed: number;
  challenges: Set<string>;
  last: Date;
};

type ChallengeTally = {
  columns: number;
  models: Set<string>;
  rounds: Set<string>;
  last: Date;
};

function parseArgs(argv: string[]) {
  const args: string[] = [];
  for (const raw of argv) {
    const eq = raw.startsWith("--") ? raw.indexOf("=") : -1;
    if (eq > 0) args.push(raw.slice(0, eq), raw.slice(eq + 1));
    else args.push(raw);
  }

  const opts = {
    days: 14,
    limit: Number.POSITIVE_INFINITY,
    only: null as "models" | "challenges" | null,
    bare: false,
    completedOnly: false,
    includeRetired: false,
  };

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--") continue; // pnpm forwards its own separator; the flags follow it
    else if (a === "--days") opts.days = Number(args[++i]);
    else if (a === "--limit") opts.limit = Number(args[++i]);
    else if (a === "--models") opts.only = "models";
    else if (a === "--challenges") opts.only = "challenges";
    else if (a === "--bare") opts.bare = true;
    else if (a === "--completed-only") opts.completedOnly = true;
    else if (a === "--include-retired") opts.includeRetired = true;
    else if (/^\d+$/.test(a)) opts.days = Number(a);
    else {
      console.error(`Unknown argument: ${a}`);
      console.error(
        "Usage: pnpm list-recent-lineups [days] [-- --limit N] [--models|--challenges]"
      );
      console.error("       [--bare] [--completed-only] [--include-retired]");
      process.exit(1);
    }
  }

  if (!Number.isFinite(opts.days) || opts.days <= 0) {
    console.error(`--days must be a positive number of days, got: ${opts.days}`);
    process.exit(1);
  }
  if (!(opts.limit > 0)) {
    console.error(`--limit must be a positive number, got: ${opts.limit}`);
    process.exit(1);
  }
  return opts;
}

const day = (d: Date) => d.toISOString().slice(5, 10); // MM-DD; the year is never in doubt here
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// Counts right-align under their headings, the name column runs left.
function table(header: string[], rows: string[][]): string {
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (cells: string[]) =>
    "  " +
    cells
      .map((c, i) => (i === cells.length - 1 ? c : c.padStart(widths[i])))
      .join("  ")
      .trimEnd();
  return [line(header), ...rows.map(line)].join("\n");
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const dbUrl = process.env.DATABASE_URL ?? `file:${path.join(__dirname, "..", "dev.db")}`;
  const prisma = new PrismaClient({ adapter: new PrismaLibSql({ url: dbUrl }) });

  const cutoff = new Date(Date.now() - opts.days * 24 * 60 * 60 * 1000);
  const runs = await prisma.run.findMany({
    where: { OR: [{ createdAt: { gte: cutoff } }, { runDate: { gte: cutoff } }] },
    select: {
      id: true,
      model: true,
      status: true,
      arenaSessionId: true,
      createdAt: true,
      runDate: true,
      challenge: { select: { slug: true } },
    },
  });

  // One column per (round, challenge, model). A run outside a round is its own.
  const columns = new Map<string, Column>();
  for (const r of runs) {
    const at = r.runDate ?? r.createdAt;
    if (at < cutoff) continue;
    const round = r.arenaSessionId ?? `run:${r.id}`;
    const key = `${round} ${r.challenge.slug} ${r.model}`;
    const ok = r.status === "completed";
    const prev = columns.get(key);
    if (prev) {
      prev.ok ||= ok;
      if (at > prev.at) prev.at = at;
    } else {
      columns.set(key, { model: r.model, challenge: r.challenge.slug, round, at, ok });
    }
  }

  const kept = [...columns.values()].filter((c) => !opts.completedOnly || c.ok);

  const models = new Map<string, ModelTally>();
  const challenges = new Map<string, ChallengeTally>();
  for (const c of kept) {
    const m = models.get(c.model);
    if (m) {
      m.columns++;
      if (!c.ok) m.failed++;
      m.challenges.add(c.challenge);
      if (c.at > m.last) m.last = c.at;
    } else {
      models.set(c.model, {
        columns: 1,
        failed: c.ok ? 0 : 1,
        challenges: new Set([c.challenge]),
        last: c.at,
      });
    }

    const ch = challenges.get(c.challenge);
    if (ch) {
      ch.columns++;
      ch.models.add(c.model);
      ch.rounds.add(c.round);
      if (c.at > ch.last) ch.last = c.at;
    } else {
      challenges.set(c.challenge, {
        columns: 1,
        models: new Set([c.model]),
        rounds: new Set([c.round]),
        last: c.at,
      });
    }
  }

  const catalog = await prisma.openRouterModel.findMany({
    where: { id: { in: [...models.keys()] } },
    select: { id: true, availableOnOpenRouter: true },
  });
  // Absent from the catalog is not retired — a script or tuned model never was in it.
  const retired = new Set(catalog.filter((m) => !m.availableOnOpenRouter).map((m) => m.id));

  const byColumnsThenRecency = <T extends { columns: number; last: Date }>(
    a: [string, T],
    b: [string, T]
  ) =>
    b[1].columns - a[1].columns ||
    b[1].last.getTime() - a[1].last.getTime() ||
    a[0].localeCompare(b[0]);

  const modelRows = [...models.entries()].sort(byColumnsThenRecency);
  const challengeRows = [...challenges.entries()].sort(byColumnsThenRecency);

  const showModels = opts.only !== "challenges";
  const showChallenges = opts.only !== "models";
  const capped = <T,>(rows: T[]) => rows.slice(0, opts.limit);

  if (!opts.bare) {
    console.log(
      `Rounds recorded in the last ${plural(opts.days, "day")} (since ` +
        `${cutoff.toISOString().slice(0, 10)}): ${plural(kept.length, "column")}, ` +
        `${plural(models.size, "model")}, ${plural(challenges.size, "challenge")}.` +
        (opts.completedOnly ? "  Failed-only columns excluded." : "")
    );
  }

  if (kept.length === 0) {
    console.log("\n  (nothing ran in that window)");
    await prisma.$disconnect();
    return;
  }

  if (showModels) {
    const rows = capped(modelRows);
    if (!opts.bare) {
      console.log("\nMODELS — by columns filled\n");
      console.log(
        table(
          ["columns", "challenges", "last", "model"],
          rows.map(([id, t]) => [
            String(t.columns),
            String(t.challenges.size),
            day(t.last),
            id +
              (retired.has(id) ? "  [retired]" : "") +
              (t.failed ? `  (${plural(t.failed, "column")} failed)` : ""),
          ])
        )
      );
      console.log('\n  ── paste into a plan\'s "add" or "lineup" ──\n');
    }
    const pasteable = rows.filter(([id]) => opts.includeRetired || !retired.has(id));
    for (const [id] of pasteable) console.log(`${MODEL_INDENT}"${id}",`);
    const dropped = rows.length - pasteable.length;
    if (dropped > 0 && !opts.bare) {
      console.log(
        `\n  (${plural(dropped, "retired model")} left out — --include-retired keeps them)`
      );
    }
  }

  if (showChallenges) {
    const rows = capped(challengeRows);
    if (!opts.bare) {
      console.log("\nCHALLENGES — by columns run on them\n");
      console.log(
        table(
          ["columns", "models", "rounds", "last", "challenge"],
          rows.map(([slug, t]) => [
            String(t.columns),
            String(t.models.size),
            String(t.rounds.size),
            day(t.last),
            slug,
          ])
        )
      );
      console.log("\n  ── paste into a plan item ──\n");
    } else if (showModels) {
      console.log("");
    }
    for (const [slug] of rows) console.log(`${CHALLENGE_INDENT}"challenge": "${slug}",`);
  }

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
