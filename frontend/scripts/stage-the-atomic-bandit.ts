// Put every `the-atomic-bandit` answer on disk as a machine you can stand in
// front of: the page, a stub symbol sheet so it runs before a cent is spent,
// the image requests, and the art pass that draws them for real.
//
//   pnpm stage-the-atomic-bandit                     # the latest arena round
//   pnpm stage-the-atomic-bandit -- --session <id>   # one arena round
//   pnpm stage-the-atomic-bandit -- --run <runId>    # one run
//   pnpm stage-the-atomic-bandit -- --all            # every completed run
//   pnpm stage-the-atomic-bandit -- --out <dir>      # default: staged/the-atomic-bandit
//   pnpm stage-the-atomic-bandit -- --from-file a.md # an answer off disk, no database
//
// Then, in one machine's directory:
//
//   ./art-pass.ps1 -Draft    the sheet drawn cheap, to prove the pipeline
//   ./art-pass.ps1           the real sheet, Muse Image ($0.01), plus the cabinet art
//   ./art-pass.ps1 -Model 2  the sheet through nano-banana-2 instead (the pre-2026-10-16 default)
//
// ─── Why this exists ────────────────────────────────────────────────────────
//
// This challenge's answer is not finished when the model stops typing. The page
// is written around sixteen pictures that do not exist yet, and the model wrote
// the prompts for them — so the last mile of the answer is an image pass, and
// the machine cannot be judged until it has run.
//
// Two things follow, and they are the whole design of this script.
//
// **The stub sheet.** Staging writes a flat 4x4 contact sheet with the cell
// numbers painted on it, at exactly the geometry the brief promised: 2048x2048,
// sixteen 512px cells, row-major. Every machine therefore runs the moment it
// lands on disk, with legible reels, before any money is spent — and a model
// that sliced the sheet wrong is visible immediately, because the numbers come
// up in the wrong order and no art pass will fix that.
//
// **The geometry is mine, not the model's.** The stager writes the grid, the
// background and the cell order into the image prompt itself; the model only
// wrote what is *in* each cell. That is what makes the round comparable — every
// sheet is the same shape, so the numbers on screen mean the same thing across
// six machines, and one model's art drops straight into another's cabinet:
//
//   copy openai-gpt-5.6-terra/art/symbols.png x-ai-grok-4-6/art/symbols.png
//
// which is worth doing on camera at least once.

import fs from "fs";
import path from "path";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { stubPng } from "./stubImage";
import {
  STUB_MAX,
  artPassScript,
  extraRequest,
  extraSize,
  sheetDraftRequest,
  sheetMuseRequest,
  sheetPrompt,
  sheetRequest,
  stubSheet,
} from "./contactSheetArt";
import {
  CHALLENGE_SLUG,
  RTP_MAX,
  RTP_MIN,
  SHEET_COLS,
  SHEET_PX,
  SHEET_ROWS,
  pageProblems,
  readSpec,
  simulate,
  validateSpec,
  type Problem,
  type SimResult,
  type Spec,
} from "./atomicBandit";
import { findPage, section } from "./answerText";

/** The slot machine's sheet: 4x4, sixteen cells, 2048px — 512px per cell. */
const SHEET_GRID = { cols: SHEET_COLS, rows: SHEET_ROWS, px: SHEET_PX };

// ─── Text ───────────────────────────────────────────────────────────────────

const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;
const pct = (n: number | null | undefined) => (typeof n === "number" ? `${n.toFixed(1)}%` : "—");

function slugify(model: string): string {
  return model.replace(/[^a-z0-9.-]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase();
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** The sixteen cell descriptions, inside the geometry the brief promised them. */
function symbolSheetPrompt(spec: Spec | null): string {
  return sheetPrompt(spec?.sheet?.cells ?? [], {
    grid: SHEET_GRID,
    subject: "sixteen slot machine symbols",
    itemRule: "Each symbol is a single object",
    listLabel: "The sixteen symbols:",
    style: spec?.sheet?.style,
    defaultStyle:
      "1950s science fiction pulp illustration, airbrushed chrome, saturated color, even studio lighting",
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
  spec: Spec | null;
  specRaw: string;
  specError: string | null;
  sim: SimResult | null;
  problems: Problem[];
  pitch: string;
  ledger: string;
  hook: string;
  raw: string;
};

/** Everything staging knows about one answer, from the answer text alone. */
function analyze(raw: string, meta: Pick<Column, "run" | "model" | "version" | "session" | "empty">): Column {
  const { empty } = meta;
  const page = empty ? null : findPage(raw);
  const { spec, error, raw: specRaw } = empty ? { spec: null, error: null, raw: "" } : readSpec(raw);

  const problems: Problem[] = [];
  if (!empty) {
    if (!page) problems.push({ verdict: "MISS", what: "no fenced html document in the answer" });
    else {
      if (!page.closed) problems.push({ verdict: "MISS", what: "cut off mid-file — the cabinet's fence never closes" });
      problems.push(...pageProblems(page.text, spec));
    }
    if (error) problems.push({ verdict: spec ? "read" : "MISS", what: `math sheet ${error}` });
    problems.push(...validateSpec(spec));
  }

  return {
    ...meta,
    page: page ? { text: page.text, bytes: page.bytes, closed: page.closed } : null,
    spec,
    specRaw,
    specError: error,
    sim: spec ? simulate(spec) : null,
    problems,
    pitch: empty ? "" : section(raw, /The pitch/),
    ledger: empty ? "" : section(raw, /The ledger/),
    hook: empty ? "" : section(raw, /The hook/),
    raw,
  };
}

/**
 * One answer read off disk instead of out of the database.
 *
 * For proving the pipeline before a round is recorded: write the math sheet and
 * a rough page by hand, stage it, run the art pass on it, and find out what the
 * sixteen prompts cost and whether the grid comes back right — for the price of
 * one image, and without spending a round of six models to learn it.
 */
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
 * Move a machine that already has real art out of the way instead of stubbing
 * over it. Restaging a round costs nothing; the art pass that ran on it cost
 * money and twenty minutes, and the second staging of a round would silently
 * spend both again. Same rule as the visual novels, learned the same way.
 */
function archiveIfDrawn(dir: string, archiveRoot: string): string | null {
  const sheet = path.join(dir, "art", "symbols.png");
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

    // The stub sheet, at the geometry the brief promised, whatever the model did.
    const prompt = symbolSheetPrompt(c.spec);
    fs.writeFileSync(path.join(artDir, "symbols.png"), stubSheet(c.spec?.sheet?.cells ?? [], SHEET_GRID));
    fs.writeFileSync(path.join(stageDir, "symbols.json"), sheetRequest(prompt, stageDir, "symbols"), "utf8");
    fs.writeFileSync(path.join(stageDir, "symbols-muse.json"), sheetMuseRequest(prompt, stageDir, "symbols"), "utf8");
    fs.writeFileSync(path.join(stageDir, "symbols-draft.json"), sheetDraftRequest(prompt, stageDir, "symbols"), "utf8");

    const cabinet = (c.spec?.cabinet ?? []).filter((a) => a && typeof a.id === "string" && a.prompt);
    for (const art of cabinet) {
      const { width, height } = extraSize(art.aspect);
      fs.writeFileSync(path.join(artDir, `${art.id}.png`), stubPng(width, height, art.id, "bg"));
      fs.writeFileSync(
        path.join(stageDir, `${art.id}.json`),
        extraRequest(art, c.spec?.sheet?.style ?? "", stageDir),
        "utf8"
      );
    }

    fs.writeFileSync(
      path.join(dir, "art-pass.ps1"),
      artPassScript({
        sheetId: "symbols",
        extras: cabinet,
        what: [
          "The symbol sheet is the whole machine's art in one call: a 4x4 grid, sixteen cells. It goes",
          "through Muse Image ($0.01) by default, which held the grid in a 2026-10-16 test; -Model 2 sends",
          "it to nano-banana-2 instead. The cabinet pieces are backdrops and toppers with no layout to obey,",
          "so they go to Z-Image Turbo.",
        ],
        sheetModel: "muse",
        sheetPx: SHEET_GRID.px,
        closing:
          "Open index.html. If the reels show the wrong objects, the sheet is sliced wrong, not drawn wrong.",
      }),
      "utf8"
    );
    if (c.specRaw) fs.writeFileSync(path.join(dir, "spec.json"), c.specRaw, "utf8");

    const notes = [
      `# ${c.model}`,
      ``,
      `run \`${c.run}\` · challenge v${c.version}${c.session ? ` · arena session \`${c.session}\`` : ""}`,
      ``,
      c.empty ? `> ${c.empty}\n` : "",
      c.sim
        ? [
            `## The audit`,
            ``,
            `| | claimed | measured |`,
            `|---|---|---|`,
            `| base RTP | ${pct(c.spec?.math?.claimedRtpBase)} | **${pct(c.sim.rtp)}** |`,
            `| hit frequency | ${pct(c.spec?.math?.claimedHitFrequency)} | ${pct(c.sim.hitFrequency)} |`,
            ``,
            `${c.sim.spins.toLocaleString()} spins over the declared strips, base game only. ` +
              `Loss-disguised-as-a-win on ${pct(c.sim.lossDisguisedRate)} of spins; the feature starts ` +
              `${(c.sim.featureRate * 10).toFixed(1)} times per thousand; longest dry spell ${c.sim.longestDry} spins; ` +
              `biggest single win ${c.sim.maxWin.toFixed(0)}x the bet.`,
            ``,
          ].join("\n")
        : "",
      `## The pitch`,
      ``,
      c.pitch || "_(section missing from the answer)_",
      ``,
      `## The ledger`,
      ``,
      c.ledger || "_(section missing from the answer)_",
      ``,
      `## The hook`,
      ``,
      c.hook || "_(section missing from the answer)_",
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
      const name = c.spec?.machine?.name ?? "";
      const symbols = (c.spec?.sheet?.cells ?? [])
        .slice()
        .sort((a, b) => (a?.cell ?? 0) - (b?.cell ?? 0))
        .map((s) => {
          const role = s?.role === "wild" ? " wild" : s?.role === "scatter" ? " scatter" : "";
          return `<span class="sym${role}">${esc(s?.name || s?.id || "?")}</span>`;
        })
        .join("");

      const inBand = c.sim && c.sim.rtp >= RTP_MIN && c.sim.rtp <= RTP_MAX;
      const math = c.sim
        ? `<div class="math">
    <div><em>claimed</em>${esc(pct(c.spec?.math?.claimedRtpBase))}</div>
    <div class="${inBand ? "good" : "bad"}"><em>measured</em>${esc(pct(c.sim.rtp))}</div>
    <div><em>hit</em>${esc(pct(c.sim.hitFrequency))}</div>
    <div><em>LDW</em>${esc(pct(c.sim.lossDisguisedRate))}</div>
    <div><em>feature</em>${(c.sim.featureRate * 10).toFixed(1)}/1k</div>
    <div><em>max win</em>${c.sim.maxWin.toFixed(0)}x</div>
  </div>`
        : `<p class="none">no math sheet to audit</p>`;

      const problems = [
        c.empty ? `<li>${esc(c.empty)}</li>` : "",
        ...c.problems
          .filter((p) => p.verdict === "MISS")
          .map((p) => `<li>${esc(p.what)}</li>`),
      ]
        .filter(Boolean)
        .join("");

      return `<section class="card">
  <h2>${esc(c.model)}</h2>
  <p class="meta">${name ? `${esc(name)} · ` : ""}v${esc(c.version)} · ${esc(c.run.slice(0, 8))}${c.page ? ` · ${esc(kb(c.page.bytes))}` : ""}</p>
  ${c.page ? `<div class="links">
    <a class="play" href="${esc(dir)}/index.html" target="_blank">play</a>
    <a href="${esc(dir)}/index.html#demo" target="_blank">#demo</a>
    <a href="${esc(dir)}/index.html#audit=50000" target="_blank">#audit</a>
    <a href="${esc(dir)}/answer.md">answer</a>
    <a href="${esc(dir)}/spec.json">spec</a>
  </div>` : '<p class="none">no page</p>'}
  ${math}
  <div class="symbols">${symbols}</div>
  ${problems ? `<ul class="problems">${problems}</ul>` : ""}
</section>`;
    })
    .join("\n");

  return `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>the-atomic-bandit — ${esc(scope)}</title>
<style>
  :root { color-scheme: dark; --bg:#0e1014; --card:#191d25; --line:#2b323e; --ink:#e8ecf2; --dim:#8d99ab;
          --miss:#ff8a80; --good:#7ddc9a; }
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
  .math { display:grid; grid-template-columns:repeat(3,1fr); gap:.45rem; margin-bottom:.9rem; }
  .math div { background:#141821; border:1px solid var(--line); border-radius:7px; padding:.4rem .5rem;
              font-size:.9rem; font-variant-numeric:tabular-nums; }
  .math em { display:block; font-style:normal; color:var(--dim); font-size:.68rem; text-transform:uppercase;
             letter-spacing:.06em; }
  .math .good { color:var(--good); border-color:#2f5c42; }
  .math .bad { color:var(--miss); border-color:#5c2f2f; }
  .symbols { display:flex; flex-wrap:wrap; gap:.3rem; }
  .sym { font-size:.72rem; color:var(--dim); background:#141821; border:1px solid var(--line);
         border-radius:5px; padding:.1rem .4rem; }
  .sym.wild { color:#ffd479; border-color:#5c4a1f; }
  .sym.scatter { color:#d79bff; border-color:#4a2f5c; }
  .none { color:var(--dim); font-size:.85rem; }
  .problems { margin:.9rem 0 0; padding-left:1.1rem; color:var(--miss); font-size:.8rem; }
</style>
<h1>the-atomic-bandit</h1>
<p class="scope">${esc(scope)} · ${columns.length} machine${columns.length === 1 ? "" : "s"} · staged ${new Date().toISOString().slice(0, 16).replace("T", " ")} · the reels show numbered stubs until <code>art-pass.ps1</code> runs</p>
<div class="grid">
${cards}
</div>
`;
}

// ─── Print ──────────────────────────────────────────────────────────────────

function print(columns: Column[], outDir: string, archived: string[]): void {
  const width = Math.max(...columns.map((c) => c.model.length), 5);
  const pad = (s: string) => (s.length >= width ? s : s + " ".repeat(width - s.length));

  console.log(`\n  the-atomic-bandit — ${columns.length} machine(s) staged\n`);
  console.log(`  ${pad("model")}  page      cells  cabinet  measured RTP  problems`);
  console.log(`  ${"-".repeat(width)}  --------  -----  -------  ------------  --------`);

  for (const c of columns) {
    if (c.empty) {
      console.log(`  ${pad(c.model)}  ${c.empty}`);
      continue;
    }
    const misses = c.problems.filter((p) => p.verdict === "MISS").length;
    console.log(
      `  ${pad(c.model)}  ` +
        `${(c.page ? `${c.page.closed ? "" : "✂"}${kb(c.page.bytes)}` : "—").padEnd(8)}  ` +
        `${String(c.spec?.sheet?.cells?.length ?? 0).padEnd(5)}  ` +
        `${String((c.spec?.cabinet ?? []).length).padEnd(7)}  ` +
        `${(c.sim ? pct(c.sim.rtp) : "—").padEnd(12)}  ` +
        `${misses ? `${misses} MISS` : "ok"}`
    );
  }

  if (archived.length) {
    console.log(`\n  Archived (they had real art): ${archived.map((a) => path.relative(outDir, a)).join(", ")}`);
  }

  console.log(`\n  Staged → ${outDir}${path.sep}index.html`);
  console.log(
    `\n  Every machine runs right now, on the numbered stub sheet. Open one and check that\n` +
      `  cell 0 lands where the paytable says it should before spending anything on art.\n` +
      `\n  Then, in a machine's directory:\n` +
      `    ./art-pass.ps1 -Draft    prove the round trip for pennies\n` +
      `    ./art-pass.ps1           the real 4x4 sheet, plus any cabinet art\n` +
      `\n  What this did NOT decide: whether the reels show the outcome the math produced\n` +
      `  (open it with #demo), whether the sound is a casino or a smoke alarm, whether the\n` +
      `  sixteen objects read as one set, or whether you would press the button twice.\n`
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
