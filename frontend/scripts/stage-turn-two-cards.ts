// Put every `turn-two-cards` answer on disk as a game you can play: the page, a
// stub deck so it plays before a cent is spent, the image requests, and the art
// pass that draws them for real.
//
//   pnpm stage-turn-two-cards                     # the latest arena round
//   pnpm stage-turn-two-cards -- --session <id>   # one arena round
//   pnpm stage-turn-two-cards -- --run <runId>    # one run
//   pnpm stage-turn-two-cards -- --all            # every completed run
//   pnpm stage-turn-two-cards -- --out <dir>      # default: staged/turn-two-cards
//   pnpm stage-turn-two-cards -- --from-file a.md # an answer off disk, no database
//
// Then, in one game's directory:
//
//   ./art-pass.ps1 -Draft    the deck drawn cheap, to prove the pipeline
//   ./art-pass.ps1           the real 3x3 deck, nano-banana, plus any extra art
//
// ─── Why this exists ────────────────────────────────────────────────────────
//
// Same shape as stage-the-atomic-bandit, and deliberately so: the geometry of
// the sheet is written by `contactSheetArt`, not by the model, so every deck in
// a round comes back the same 3x3 and one model's animals drop straight into
// another model's board.
//
// The stub deck matters more here than it does on the slot machine. A memory
// game whose eight faces are indistinguishable cannot be played at all, so the
// numbered stub — eight colored cells and a ninth for the back — is not a
// placeholder for the art. It is a playable deck, and it is also the test: play
// one round on the stubs and a board that shows card 3 where the model's own
// manifest says card 5 tells you the sheet is sliced wrong, before any money is
// spent finding that out with animals.

import fs from "fs";
import path from "path";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { stubPng } from "./stubImage";
import { findPage, section } from "./answerText";
import {
  STUB_MAX,
  artPassScript,
  extraRequest,
  extraSize,
  sheetDraftRequest,
  sheetPrompt,
  sheetRequest,
  stubSheet,
} from "./contactSheetArt";
import {
  CHALLENGE_SLUG,
  SHEET_COLS,
  SHEET_PX,
  SHEET_ROWS,
  animalsOf,
  pageProblems,
  readManifest,
  validateManifest,
  type Cell,
  type Manifest,
  type Problem,
} from "./turnTwoCards";

/** The deck sheet: 3x3, nine cells, 2048px. */
const SHEET_GRID = { cols: SHEET_COLS, rows: SHEET_ROWS, px: SHEET_PX };

// ─── Text ───────────────────────────────────────────────────────────────────

const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;

function slugify(model: string): string {
  return model.replace(/[^a-z0-9.-]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase();
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** The nine cell descriptions, inside the geometry the brief promised them. */
function deckSheetPrompt(manifest: Manifest | null): string {
  return sheetPrompt(manifest?.sheet?.cells ?? [], {
    grid: SHEET_GRID,
    subject: "nine playing card illustrations — eight animals and one card back",
    itemRule: "Each cell holds a single subject",
    listLabel: "The nine cells:",
    style: manifest?.sheet?.style,
    defaultStyle: "naturalistic illustration, rich color, even studio lighting, isolated subject on flat black",
    emptyCell: "an empty cell — nothing at all, flat black",
  });
}

// ─── Collect ────────────────────────────────────────────────────────────────

type Column = {
  run: string;
  model: string;
  version: string;
  session: string | null;
  empty: string | null;
  page: { text: string; bytes: number; closed: boolean } | null;
  manifest: Manifest | null;
  manifestRaw: string;
  animals: Cell[];
  problems: Problem[];
  pitch: string;
  notes: string;
  raw: string;
};

function analyze(raw: string, meta: Pick<Column, "run" | "model" | "version" | "session" | "empty">): Column {
  const { empty } = meta;
  const page = empty ? null : findPage(raw);
  const { manifest, error, raw: manifestRaw } = empty
    ? { manifest: null, error: null, raw: "" }
    : readManifest(raw);

  const problems: Problem[] = [];
  if (!empty) {
    if (!page) problems.push({ verdict: "MISS", what: "no fenced html document in the answer" });
    else {
      if (!page.closed) problems.push({ verdict: "MISS", what: "cut off mid-file — the page's fence never closes" });
      problems.push(...pageProblems(page.text, manifest));
    }
    if (error) problems.push({ verdict: manifest ? "read" : "MISS", what: `art manifest ${error}` });
    problems.push(...validateManifest(manifest));
  }

  return {
    ...meta,
    page: page ? { text: page.text, bytes: page.bytes, closed: page.closed } : null,
    manifest,
    manifestRaw,
    animals: animalsOf(manifest),
    problems,
    pitch: empty ? "" : section(raw, /The pitch/),
    notes: empty ? "" : section(raw, /The notes/),
    raw,
  };
}

/** One answer read off disk instead of out of the database. */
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
      console.log("No arena rounds for this challenge yet — pass --all to stage every run.");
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

// ─── Stage ──────────────────────────────────────────────────────────────────

/**
 * Move a game that already has real art out of the way instead of stubbing over
 * it. Restaging a round costs nothing; the art pass that ran on it cost money
 * and minutes, and the second staging would silently spend both again.
 */
function archiveIfDrawn(dir: string, archiveRoot: string): string | null {
  const sheet = path.join(dir, "art", "cards.png");
  if (!fs.existsSync(sheet) || fs.statSync(sheet).size <= STUB_MAX) return null;

  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const to = path.join(archiveRoot, stamp, path.basename(dir));
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.renameSync(dir, to);
  return to;
}

function stage(columns: Column[], outDir: string, scope: string): string[] {
  const archived: string[] = [];
  fs.mkdirSync(outDir, { recursive: true });

  for (const c of columns) {
    const dir = path.join(outDir, slugify(c.model));
    if (fs.existsSync(dir)) {
      const moved = archiveIfDrawn(dir, path.join(outDir, "_archive"));
      if (moved) archived.push(moved);
      else fs.rmSync(dir, { recursive: true, force: true });
    }

    const artDir = path.join(dir, "art");
    const stageDir = path.join(dir, "_art");
    fs.mkdirSync(artDir, { recursive: true });
    fs.mkdirSync(stageDir, { recursive: true });

    if (c.page) fs.writeFileSync(path.join(dir, "index.html"), c.page.text, "utf8");

    const prompt = deckSheetPrompt(c.manifest);
    fs.writeFileSync(path.join(artDir, "cards.png"), stubSheet(c.manifest?.sheet?.cells ?? [], SHEET_GRID));
    fs.writeFileSync(path.join(stageDir, "cards.json"), sheetRequest(prompt, stageDir, "cards"), "utf8");
    fs.writeFileSync(path.join(stageDir, "cards-draft.json"), sheetDraftRequest(prompt, stageDir, "cards"), "utf8");

    const extras = (c.manifest?.extras ?? []).filter((a) => a && typeof a.id === "string" && a.prompt);
    for (const art of extras) {
      const { width, height } = extraSize(art.aspect, 16 / 9);
      fs.writeFileSync(path.join(artDir, `${art.id}.png`), stubPng(width, height, art.id, "bg"));
      fs.writeFileSync(
        path.join(stageDir, `${art.id}.json`),
        extraRequest(art, c.manifest?.sheet?.style ?? "", stageDir),
        "utf8"
      );
    }

    fs.writeFileSync(
      path.join(dir, "art-pass.ps1"),
      artPassScript({
        sheetId: "cards",
        extras,
        what: [
          "The deck is one call: a 3x3 grid, eight animals and a card back. It goes through",
          "nano-banana because a grid instruction is a prompt-following job. Any extra art is a",
          "background with no layout to obey, so it goes to Z-Image Turbo instead.",
        ],
        closing:
          "Open index.html and play a round. If two cards that match show different animals, the sheet is sliced wrong.",
      }),
      "utf8"
    );

    if (c.manifestRaw) fs.writeFileSync(path.join(dir, "manifest.json"), c.manifestRaw, "utf8");

    const notes = [
      `# ${c.model}`,
      ``,
      `run \`${c.run}\` · challenge v${c.version}${c.session ? ` · arena session \`${c.session}\`` : ""}`,
      ``,
      c.empty ? `> ${c.empty}\n` : "",
      c.animals.length ? `## The deck\n` : "",
      ...c.animals.map((a) => `- **${a.name || a.id}** — ${(a.fact ?? "_(no fact)_").trim()}`),
      ``,
      `## The pitch`,
      ``,
      c.pitch || "_(section missing from the answer)_",
      ``,
      `## The notes`,
      ``,
      c.notes || "_(section missing from the answer)_",
      ``,
      `---`,
      ``,
      `## The whole answer`,
      ``,
      c.raw,
      ``,
    ].join("\n");
    fs.writeFileSync(path.join(dir, "answer.md"), notes, "utf8");
  }

  fs.writeFileSync(path.join(outDir, "index.html"), contactSheet(columns, scope), "utf8");
  return archived;
}

// ─── The contact sheet ──────────────────────────────────────────────────────

function contactSheet(columns: Column[], scope: string): string {
  const cards = columns
    .map((c) => {
      const dir = slugify(c.model);
      const name = c.manifest?.game?.name ?? "";
      const deck = c.animals
        .map((a) => `<li><b>${esc(a.name || a.id)}</b> ${esc((a.fact ?? "").trim())}</li>`)
        .join("");

      const problems = [
        c.empty ? `<li>${esc(c.empty)}</li>` : "",
        ...c.problems.filter((p) => p.verdict === "MISS").map((p) => `<li>${esc(p.what)}</li>`),
      ]
        .filter(Boolean)
        .join("");

      return `<section class="card">
  <h2>${esc(c.model)}</h2>
  <p class="meta">${name ? `${esc(name)} · ` : ""}v${esc(c.version)} · ${esc(c.run.slice(0, 8))}${c.page ? ` · ${esc(kb(c.page.bytes))}` : ""}</p>
  ${c.page ? `<div class="links">
    <a class="play" href="${esc(dir)}/index.html" target="_blank">play</a>
    <a href="${esc(dir)}/index.html#demo" target="_blank">#demo</a>
    <a href="${esc(dir)}/answer.md">answer</a>
    <a href="${esc(dir)}/manifest.json">manifest</a>
  </div>` : '<p class="none">no page</p>'}
  ${deck ? `<ul class="deck">${deck}</ul>` : '<p class="none">no deck</p>'}
  ${problems ? `<ul class="problems">${problems}</ul>` : ""}
</section>`;
    })
    .join("\n");

  return `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>turn-two-cards — ${esc(scope)}</title>
<style>
  :root { color-scheme: dark; --bg:#0e1014; --card:#191d25; --line:#2b323e; --ink:#e8ecf2; --dim:#8d99ab; --miss:#ff8a80; }
  body { margin:0; padding:2rem; background:var(--bg); color:var(--ink);
         font:15px/1.5 ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif; }
  h1 { font-size:1.35rem; margin:0 0 .25rem; }
  .scope { color:var(--dim); margin:0 0 2rem; font-size:.9rem; }
  .grid { display:grid; gap:1rem; grid-template-columns:repeat(auto-fill,minmax(340px,1fr)); }
  .card { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:1rem 1.1rem; }
  .card h2 { font-size:1rem; margin:0; font-family:ui-monospace,SFMono-Regular,Consolas,monospace; }
  .meta { color:var(--dim); font-size:.78rem; margin:.2rem 0 .9rem; }
  .links { display:flex; gap:.4rem; flex-wrap:wrap; margin-bottom:.9rem; }
  .links a { padding:.4rem .7rem; border-radius:7px; background:#232936; border:1px solid var(--line);
             color:var(--ink); text-decoration:none; font-size:.82rem; }
  .links a:hover { border-color:#4a90d9; }
  .links .play { background:#2f3a4d; font-weight:700; }
  .deck { margin:0; padding-left:1.1rem; font-size:.82rem; color:var(--dim); }
  .deck b { color:var(--ink); font-weight:600; }
  .none { color:var(--dim); font-size:.85rem; }
  .problems { margin:.9rem 0 0; padding-left:1.1rem; color:var(--miss); font-size:.8rem; }
</style>
<h1>turn-two-cards</h1>
<p class="scope">${esc(scope)} · ${columns.length} game${columns.length === 1 ? "" : "s"} · staged ${new Date().toISOString().slice(0, 16).replace("T", " ")} · the cards show numbered stubs until <code>art-pass.ps1</code> runs · nothing below has been checked for truth</p>
<div class="grid">
${cards}
</div>
`;
}

// ─── Print ──────────────────────────────────────────────────────────────────

function print(columns: Column[], outDir: string, archived: string[]): void {
  const width = Math.max(...columns.map((c) => c.model.length), 5);
  const pad = (s: string) => (s.length >= width ? s : s + " ".repeat(width - s.length));

  console.log(`\n  turn-two-cards — ${columns.length} game(s) staged\n`);
  console.log(`  ${pad("model")}  page      animals  extras  problems`);
  console.log(`  ${"-".repeat(width)}  --------  -------  ------  --------`);

  for (const c of columns) {
    if (c.empty) {
      console.log(`  ${pad(c.model)}  ${c.empty}`);
      continue;
    }
    const misses = c.problems.filter((p) => p.verdict === "MISS").length;
    console.log(
      `  ${pad(c.model)}  ` +
        `${(c.page ? `${c.page.closed ? "" : "✂"}${kb(c.page.bytes)}` : "—").padEnd(8)}  ` +
        `${String(c.animals.length).padEnd(7)}  ` +
        `${String((c.manifest?.extras ?? []).length).padEnd(6)}  ` +
        `${misses ? `${misses} MISS` : "ok"}`
    );
  }

  if (archived.length) {
    console.log(`\n  Archived (they had real art): ${archived.map((a) => path.relative(outDir, a)).join(", ")}`);
  }

  console.log(`\n  Staged → ${outDir}${path.sep}index.html`);
  console.log(
    `\n  Every game is playable right now on the numbered stub deck. Play one round before\n` +
      `  spending anything on art: a pair that matches and shows two different numbers is a\n` +
      `  sheet sliced wrong, and no animal will fix it.\n` +
      `\n  Then, in a game's directory:\n` +
      `    ./art-pass.ps1 -Draft    prove the round trip for pennies\n` +
      `    ./art-pass.ps1           the real 3x3 deck, plus any extra art\n` +
      `\n  What this did NOT decide: the game. Turn three cards fast and see what happens.\n`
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

  const outIdx = argv.indexOf("--out");
  const outDir = path.resolve(
    outIdx >= 0 && argv[outIdx + 1] ? argv[outIdx + 1]! : path.join(__dirname, "..", "staged", CHALLENGE_SLUG)
  );
  const scope = argv.includes("--all")
    ? "every completed run"
    : columns[0]?.session
      ? `arena session ${columns[0].session}`
      : `run ${columns[0]?.run ?? "?"}`;

  const archived = stage(columns, outDir, scope);
  print(columns, outDir, archived);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
