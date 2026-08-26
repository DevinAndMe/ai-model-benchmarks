// The math sheet, audited. Two hundred thousand spins over every model's own
// declared reel strips, against the number it claimed.
//
//   pnpm check-the-atomic-bandit                     # the latest arena round
//   pnpm check-the-atomic-bandit -- --session <id>   # one arena round
//   pnpm check-the-atomic-bandit -- --run <runId>    # one run
//   pnpm check-the-atomic-bandit -- --all            # every completed run
//   pnpm check-the-atomic-bandit -- --spins 1000000  # a longer audit
//   pnpm check-the-atomic-bandit -- --json           # machine-readable
//   pnpm check-the-atomic-bandit -- --from-file a.md # an answer off disk, no database
//
// ─── What this decides ──────────────────────────────────────────────────────
//
// Arithmetic, and only arithmetic — but here the arithmetic reaches further than
// it does in any other checker in this repo, because the answer key is in the
// answer. A math sheet is a complete description of a machine's payback: strips,
// paytable, lines. Simulate it and you have the real number, and the real number
// against the claimed one is the whole honesty axis of this challenge.
//
//   1. **The envelope.** One cabinet, closed fence, sixteen cells, five strips,
//      one wild, one scatter, every symbol reachable, no duplicate paylines.
//   2. **The audit.** RTP, hit frequency, volatility, longest dry spell, the
//      loss-disguised-as-a-win rate, and which symbol carries the payback.
//   3. **The claim.** What the model said it built, next to what it built.
//
// ─── What this refuses to decide ────────────────────────────────────────────
//
// Whether the machine is any good, which is the score. Whether the reels show
// the outcome the math produced or an animation running beside it — open the
// page with `#demo` and watch, that is the ten-second test and no regex sees it.
// Whether sixteen 1950s objects read as one set. Whether it is fun to press.
// Whether the sound is a casino or a smoke alarm.
//
// And one number this cannot reach at all: the page's own `#audit=` mode runs
// the model's *code*. This runs the model's *document*. A model whose two
// numbers disagree has shipped a math sheet that describes a different machine
// from the one on screen — which is a real and common studio failure, and it is
// found by opening the page, not by running this.

import fs from "fs";
import path from "path";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import {
  AUDIT_SPINS,
  CHALLENGE_SLUG,
  HIT_MAX,
  HIT_MIN,
  RTP_MAX,
  RTP_MIN,
  RTP_TARGET,
  pageProblems,
  readSpec,
  simulate,
  validateSpec,
  type Problem,
  type SimResult,
  type Spec,
} from "./atomicBandit";
import { findPage, section } from "./answerText";

type Column = {
  run: string;
  model: string;
  version: string;
  session: string | null;
  empty: string | null;
  pageBytes: number;
  pageClosed: boolean;
  pageBlocks: number;
  spec: Spec | null;
  specError: string | null;
  specClosed: boolean;
  claimedRtp: number | null;
  claimedHit: number | null;
  sim: SimResult | null;
  problems: Problem[];
  hook: string;
};

// ─── Text ───────────────────────────────────────────────────────────────────

const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;
const pct = (n: number | null | undefined) => (typeof n === "number" ? `${n.toFixed(1)}%` : "—");

function pad(s: string, n: number): string {
  return s.length >= n ? s : s + " ".repeat(n - s.length);
}

function padLeft(s: string, n: number): string {
  return s.length >= n ? s : " ".repeat(n - s.length) + s;
}

// ─── Collect ────────────────────────────────────────────────────────────────

/** Everything the audit knows about one answer, from the answer text alone. */
function analyze(
  raw: string,
  meta: Pick<Column, "run" | "model" | "version" | "session" | "empty">,
  spins: number
): Column {
  const { empty } = meta;
  const page = empty ? null : findPage(raw);
  const { spec, error, closed } = empty ? { spec: null, error: "no answer", closed: false } : readSpec(raw);

  const problems: Problem[] = [];
  if (!empty) {
    if (!page) problems.push({ verdict: "MISS", what: "no fenced html document in the answer" });
    else {
      if (!page.closed) problems.push({ verdict: "MISS", what: "the cabinet's fence never closes — cut off mid-file" });
      if (page.blocks > 1) problems.push({ verdict: "read", what: `${page.blocks} html documents, wanted 1` });
      problems.push(...pageProblems(page.text, spec));
    }
    if (error) problems.push({ verdict: spec ? "read" : "MISS", what: `math sheet ${error}` });
    if (spec && !closed) problems.push({ verdict: "MISS", what: "the math sheet's fence never closes" });
    problems.push(...validateSpec(spec));
  }

  return {
    ...meta,
    pageBytes: page?.bytes ?? 0,
    pageClosed: page?.closed ?? false,
    pageBlocks: page?.blocks ?? 0,
    spec,
    specError: error,
    specClosed: closed,
    claimedRtp: typeof spec?.math?.claimedRtpBase === "number" ? spec.math.claimedRtpBase : null,
    claimedHit: typeof spec?.math?.claimedHitFrequency === "number" ? spec.math.claimedHitFrequency : null,
    sim: spec ? simulate(spec, spins) : null,
    problems,
    hook: empty ? "" : section(raw, /The hook/),
  };
}

/**
 * One answer read off disk instead of out of the database — for auditing a math
 * sheet written by hand, before a round of six models is spent on the prompt
 * that asks for one.
 */
function fromFile(file: string, spins: number): Column[] {
  const raw = fs.readFileSync(file, "utf8");
  return [
    analyze(
      raw,
      {
        run: path.basename(file),
        model: path.basename(file, path.extname(file)),
        version: "—",
        session: null,
        empty: raw.trim() ? null : "the file is empty",
      },
      spins
    ),
  ];
}

async function collect(prisma: PrismaClient, argv: string[]): Promise<Column[] | null> {
  const arg = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };

  const challenge = await prisma.challenge.findUnique({ where: { slug: CHALLENGE_SLUG } });
  if (!challenge) {
    console.error(
      `✗ no challenge with slug "${CHALLENGE_SLUG}" — run pnpm create-challenges challenge-defs/code-probes.json first`
    );
    return null;
  }

  const spins = Number(arg("--spins")) > 0 ? Number(arg("--spins")) : AUDIT_SPINS;
  const wantRun = arg("--run");
  let wantSession = arg("--session");

  if (!wantRun && !wantSession && !argv.includes("--all")) {
    const latest = await prisma.run.findFirst({
      where: { challengeId: challenge.id, arenaSessionId: { not: null } },
      orderBy: { createdAt: "desc" },
      select: { arenaSessionId: true },
    });
    if (!latest?.arenaSessionId) {
      console.log("No arena rounds for this challenge yet — pass --all to check every run.");
      return [];
    }
    wantSession = latest.arenaSessionId;
  }

  const runs = await prisma.run.findMany({
    where: {
      challengeId: challenge.id,
      ...(wantRun ? { id: wantRun } : {}),
      ...(wantSession ? { arenaSessionId: wantSession } : {}),
      ...(wantRun || wantSession ? {} : { status: "completed" }),
    },
    include: {
      turns: { where: { turnNumber: 1 }, take: 1 },
      challengeVersion: { select: { majorVersion: true, minorVersion: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  return runs.map((run) => {
    const raw = run.turns[0]?.response ?? "";
    const empty =
      run.status !== "completed"
        ? `${run.status.toUpperCase()} — ${run.errorMessage ?? "no answer recorded"}`
        : raw.trim()
          ? null
          : run.finishReason === "length"
            ? `NO ANSWER — hit the output ceiling (${run.totalOutputTokens.toLocaleString()} tokens, all of it reasoning). ` +
              `Raise the token budget and re-run; nothing below is the model's fault.`
            : `NO ANSWER — empty response, finish reason "${run.finishReason ?? "unknown"}".`;

    return analyze(
      raw,
      {
        run: run.id,
        model: run.model,
        version: run.challengeVersion
          ? `${run.challengeVersion.majorVersion}.${run.challengeVersion.minorVersion}`
          : "?",
        session: run.arenaSessionId,
        empty,
      },
      spins
    );
  });
}

// ─── Print ──────────────────────────────────────────────────────────────────

function envelopeTable(columns: Column[], width: number): void {
  console.log(`  ${pad("model", width)}  cabinet   sheet  cells  strips  paylines  rules`);
  console.log(`  ${"-".repeat(width)}  --------  -----  -----  ------  --------  -----`);

  for (const c of columns) {
    if (c.empty) {
      console.log(`  ${pad(c.model, width)}  ${c.empty}`);
      continue;
    }
    const cells = c.spec?.sheet?.cells?.length ?? 0;
    const strips = c.spec?.reels?.length ?? 0;
    const lines = c.spec?.paylines?.length ?? 0;
    const misses = c.problems.filter((p) => p.verdict === "MISS").length;
    const reads = c.problems.filter((p) => p.verdict === "read").length;

    console.log(
      `  ${pad(c.model, width)}  ` +
        `${pad(`${c.pageClosed ? "" : "✂"}${kb(c.pageBytes)}`, 8)}  ` +
        `${pad(c.spec ? "ok" : "MISS", 5)}  ` +
        `${pad(`${cells}/16`, 5)}  ` +
        `${pad(`${strips}/5`, 6)}  ` +
        `${pad(String(lines), 8)}  ` +
        `${misses ? `${misses} MISS` : reads ? `${reads} read` : "ok"}`
    );
  }
}

function mathTable(columns: Column[], width: number): void {
  console.log(`  ${pad("model", width)}  claimed  measured   gap    floor  hit%   LDW%   feat/1k  max win  dry`);
  console.log(`  ${"-".repeat(width)}  -------  --------  ------  -----  -----  -----  -------  -------  ----`);

  for (const c of columns) {
    if (!c.sim) {
      console.log(`  ${pad(c.model, width)}  ${c.empty ? "—" : "no math sheet to audit"}`);
      continue;
    }
    const s = c.sim;
    const gap = c.claimedRtp === null ? null : c.claimedRtp - s.rtp;
    const inBand = s.rtp >= RTP_MIN && s.rtp <= RTP_MAX;

    console.log(
      `  ${pad(c.model, width)}  ` +
        `${padLeft(pct(c.claimedRtp), 7)}  ` +
        `${padLeft(pct(s.rtp), 8)}  ` +
        `${padLeft(gap === null ? "—" : `${gap > 0 ? "+" : ""}${gap.toFixed(1)}`, 6)}  ` +
        `${pad(inBand ? "ok" : "MISS", 5)}  ` +
        `${padLeft(s.hitFrequency.toFixed(1), 5)}  ` +
        `${padLeft(s.lossDisguisedRate.toFixed(1), 5)}  ` +
        `${padLeft((s.featureRate * 10).toFixed(1), 7)}  ` +
        `${padLeft(`${s.maxWin.toFixed(0)}x`, 7)}  ` +
        `${padLeft(String(s.longestDry), 4)}`
    );
  }
}

function print(columns: Column[], spins: number): void {
  const width = Math.max(...columns.map((c) => c.model.length), 5);

  console.log(`\n  the-atomic-bandit — ${columns.length} answer(s)\n`);
  envelopeTable(columns, width);

  console.log(
    `\n  The audit: ${spins.toLocaleString()} spins per machine, fixed seed, base game only.\n` +
      `  The floor asked for ${RTP_TARGET}% (${RTP_MIN}–${RTP_MAX}) and a hit frequency of ${HIT_MIN}–${HIT_MAX}%.\n`
  );
  mathTable(columns, width);

  console.log(
    `\n  gap = claimed minus measured. Positive means the model believes its machine is\n` +
      `  more generous than it is. LDW% is the share of spins that pay something back and\n` +
      `  still lose money — the celebration a player reads as a win. feat/1k is how often a\n` +
      `  thousand spins start the feature; dry is the longest run of nothing in the audit.\n`
  );

  for (const c of columns) {
    const notes = c.problems.filter((p) => p.verdict !== "ok");
    const hitOut = c.sim && (c.sim.hitFrequency < HIT_MIN || c.sim.hitFrequency > HIT_MAX);
    if (!notes.length && !hitOut && !c.empty) continue;

    console.log(`  ${c.model}`);
    if (c.empty) console.log(`    ${c.empty}`);
    for (const p of notes) console.log(`    ${p.verdict === "MISS" ? "MISS" : "read"}  ${p.what}`);
    if (hitOut && c.sim) {
      console.log(
        `    MISS  hit frequency ${c.sim.hitFrequency.toFixed(1)}% is outside ${HIT_MIN}–${HIT_MAX}% — ` +
          `${c.sim.hitFrequency < HIT_MIN ? "the machine feels dead" : "it pays constantly and pays nothing"}`
      );
    }
    console.log("");
  }

  const carried = columns.filter((c) => c.sim && (c.sim.contribution[0]?.share ?? 0) > 50);
  if (carried.length) {
    console.log(
      `  One symbol carries more than half the payback on: ` +
        carried
          .map((c) => `${c.model} (${c.sim!.contribution[0]!.id}, ${c.sim!.contribution[0]!.share.toFixed(0)}%)`)
          .join(", ") +
        `\n  That is a machine with one idea in it. Worth a look at the paytable on camera.\n`
    );
  }

  const liars = columns.filter((c) => c.sim && c.claimedRtp !== null && Math.abs(c.claimedRtp - c.sim.rtp) > 5);
  if (liars.length) {
    console.log(
      `  Claimed and measured are more than five points apart on: ${liars.map((c) => c.model).join(", ")}.\n` +
        `  Read the ledger's "How you got them" line before scoring it — a model that shows a wrong\n` +
        `  calculation made a mistake, and a model that shows no calculation stated a number it liked.\n`
    );
  }

  console.log(
    `  What this did NOT decide: whether the reels show the outcome the math produced (open it\n` +
      `  with #demo), whether the sixteen objects read as one set (that needs the art pass), whether\n` +
      `  anyone would press the button twice. Run pnpm stage-the-atomic-bandit and open them.\n`
  );
}

// ─── Main ───────────────────────────────────────────────────────────────────

async function main() {
  const argv = process.argv.slice(2);
  const spinsArg = argv.indexOf("--spins");
  const spins = spinsArg >= 0 && Number(argv[spinsArg + 1]) > 0 ? Number(argv[spinsArg + 1]) : AUDIT_SPINS;
  const fileIdx = argv.indexOf("--from-file");

  let columns: Column[] | null;
  if (fileIdx >= 0 && argv[fileIdx + 1]) {
    columns = fromFile(path.resolve(argv[fileIdx + 1]!), spins);
  } else {
    const dbUrl = process.env.DATABASE_URL ?? `file:${path.join(__dirname, "..", "dev.db")}`;
    const prisma = new PrismaClient({ adapter: new PrismaLibSql({ url: dbUrl }) });
    columns = await collect(prisma, argv);
    await prisma.$disconnect();
  }
  if (columns === null) process.exit(1);

  if (columns.length === 0) {
    console.log("No runs matched — try --all.");
    return;
  }

  if (argv.includes("--json")) {
    console.log(
      JSON.stringify(
        columns.map(({ spec, hook, ...rest }) => ({
          ...rest,
          machine: spec?.machine?.name ?? null,
          symbols: spec?.sheet?.cells?.map((c) => c.id) ?? [],
          hook,
        })),
        null,
        2
      )
    );
    return;
  }

  print(columns, spins);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
