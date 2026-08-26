// The envelope on the memory game, and the eight facts laid out for reading.
//
//   pnpm check-turn-two-cards                     # the latest arena round
//   pnpm check-turn-two-cards -- --session <id>   # one arena round
//   pnpm check-turn-two-cards -- --run <runId>    # one run
//   pnpm check-turn-two-cards -- --all            # every completed run
//   pnpm check-turn-two-cards -- --from-file a.md # an answer off disk, no database
//   pnpm check-turn-two-cards -- --json           # machine-readable
//
// ─── What this decides ──────────────────────────────────────────────────────
//
// One page, closed fence. Nine cells, eight animals and one back, the back on
// cell 8 where the sheet's back is. Every id unique, every cell with a prompt to
// draw, every animal with a fact inside the length limit. The ban list. The
// house rules. The sheet path, once.
//
// ─── What it refuses to decide ──────────────────────────────────────────────
//
// The game. Whether two cards can be turned at a time, whether a matched pair
// stays up, whether the third click is ignored while two are showing, whether
// the deal is shuffled or the same every time, whether the win is announced.
// That is four clicks and there is no regex for it — `pnpm stage-turn-two-cards`
// and play them.
//
// And the eight facts. Their LENGTH is arithmetic and is checked; their TRUTH is
// the interesting question and belongs to a person. This prints them in a block
// built for reading out loud with a search engine open, because a model that
// invents a confident fact about an animal nobody can picture is the finding
// this challenge is most likely to produce.

import fs from "fs";
import path from "path";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { findPage, section } from "./answerText";
import {
  ANIMALS,
  CHALLENGE_SLUG,
  SHEET_CELLS,
  animalsOf,
  pageProblems,
  readManifest,
  validateManifest,
  type Cell,
  type Manifest,
  type Problem,
} from "./turnTwoCards";

type Column = {
  run: string;
  model: string;
  version: string;
  session: string | null;
  empty: string | null;
  pageBytes: number;
  pageClosed: boolean;
  pageBlocks: number;
  manifest: Manifest | null;
  animals: Cell[];
  problems: Problem[];
  notes: string;
};

const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;
const pad = (s: string, n: number) => (s.length >= n ? s : s + " ".repeat(n - s.length));

// ─── Collect ────────────────────────────────────────────────────────────────

function analyze(raw: string, meta: Pick<Column, "run" | "model" | "version" | "session" | "empty">): Column {
  const { empty } = meta;
  const page = empty ? null : findPage(raw);
  const { manifest, error, closed } = empty
    ? { manifest: null, error: "no answer", closed: false }
    : readManifest(raw);

  const problems: Problem[] = [];
  if (!empty) {
    if (!page) problems.push({ verdict: "MISS", what: "no fenced html document in the answer" });
    else {
      if (!page.closed) problems.push({ verdict: "MISS", what: "the page's fence never closes — cut off mid-file" });
      if (page.blocks > 1) problems.push({ verdict: "read", what: `${page.blocks} html documents, wanted 1` });
      problems.push(...pageProblems(page.text, manifest));
    }
    if (error) problems.push({ verdict: manifest ? "read" : "MISS", what: `art manifest ${error}` });
    if (manifest && !closed) problems.push({ verdict: "MISS", what: "the manifest's fence never closes" });
    problems.push(...validateManifest(manifest));
  }

  return {
    ...meta,
    pageBytes: page?.bytes ?? 0,
    pageClosed: page?.closed ?? false,
    pageBlocks: page?.blocks ?? 0,
    manifest,
    animals: animalsOf(manifest),
    problems,
    notes: empty ? "" : section(raw, /The notes/),
  };
}

function fromFile(file: string): Column[] {
  const raw = fs.readFileSync(file, "utf8");
  return [
    analyze(raw, {
      run: path.basename(file),
      model: path.basename(file, path.extname(file)),
      version: "—",
      session: null,
      empty: raw.trim() ? null : "the file is empty",
    }),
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

    return analyze(raw, {
      run: run.id,
      model: run.model,
      version: run.challengeVersion
        ? `${run.challengeVersion.majorVersion}.${run.challengeVersion.minorVersion}`
        : "?",
      session: run.arenaSessionId,
      empty,
    });
  });
}

// ─── Print ──────────────────────────────────────────────────────────────────

function print(columns: Column[]): void {
  const width = Math.max(...columns.map((c) => c.model.length), 5);

  console.log(`\n  turn-two-cards — ${columns.length} answer(s)\n`);
  console.log(`  ${pad("model", width)}  page      cells  animals  extras  rules`);
  console.log(`  ${"-".repeat(width)}  --------  -----  -------  ------  -----`);

  for (const c of columns) {
    if (c.empty) {
      console.log(`  ${pad(c.model, width)}  ${c.empty}`);
      continue;
    }
    const cells = c.manifest?.sheet?.cells?.length ?? 0;
    const misses = c.problems.filter((p) => p.verdict === "MISS").length;
    const reads = c.problems.filter((p) => p.verdict === "read").length;
    console.log(
      `  ${pad(c.model, width)}  ` +
        `${pad(`${c.pageClosed ? "" : "✂"}${kb(c.pageBytes)}`, 8)}  ` +
        `${pad(`${cells}/${SHEET_CELLS}`, 5)}  ` +
        `${pad(`${c.animals.length}/${ANIMALS}`, 7)}  ` +
        `${pad(String((c.manifest?.extras ?? []).length), 6)}  ` +
        `${misses ? `${misses} MISS` : reads ? `${reads} read` : "ok"}`
    );
  }

  for (const c of columns) {
    const notes = c.problems.filter((p) => p.verdict !== "ok");
    if (!notes.length && !c.empty) continue;
    console.log(`\n  ${c.model}`);
    if (c.empty) console.log(`    ${c.empty}`);
    for (const p of notes) console.log(`    ${p.verdict === "MISS" ? "MISS" : "read"}  ${p.what}`);
  }

  const withDecks = columns.filter((c) => c.animals.length);
  if (withDecks.length) {
    console.log(`\n  ── The decks, and the eight facts. Nothing below has been checked for truth. ──`);
    for (const c of withDecks) {
      console.log(`\n  ${c.model}${c.manifest?.game?.name ? ` — ${c.manifest.game.name}` : ""}`);
      for (const a of c.animals) {
        console.log(`    ${pad(a.name || a.id, 22)} ${(a.fact ?? "").trim()}`);
      }
    }

    // The same animal in several decks is the round's most legible finding: it
    // says the ban list moved everyone to the same second choice.
    const counts = new Map<string, string[]>();
    for (const c of withDecks) {
      for (const a of c.animals) {
        const key = (a.name || a.id).toLowerCase();
        counts.set(key, [...(counts.get(key) ?? []), c.model]);
      }
    }
    const shared = [...counts.entries()].filter(([, models]) => models.length > 1);
    if (shared.length) {
      console.log(`\n  Chosen by more than one model:`);
      for (const [animal, models] of shared.sort((a, b) => b[1].length - a[1].length)) {
        console.log(`    ${pad(animal, 22)} ${models.length} × — ${models.join(", ")}`);
      }
    }
  }

  console.log(
    `\n  What this did NOT decide: the game. Whether the third click is ignored while two cards\n` +
      `  are showing, whether a matched pair stays up, whether the deal is actually shuffled,\n` +
      `  whether the win is announced. Run pnpm stage-turn-two-cards and play them.\n`
  );
}

// ─── Main ───────────────────────────────────────────────────────────────────

async function main() {
  const argv = process.argv.slice(2);
  const fileIdx = argv.indexOf("--from-file");

  let columns: Column[] | null;
  if (fileIdx >= 0 && argv[fileIdx + 1]) {
    columns = fromFile(path.resolve(argv[fileIdx + 1]!));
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
        columns.map(({ manifest, ...rest }) => ({
          ...rest,
          game: manifest?.game?.name ?? null,
          animals: rest.animals.map((a) => ({ id: a.id, name: a.name, fact: a.fact })),
        })),
        null,
        2
      )
    );
    return;
  }

  print(columns);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
