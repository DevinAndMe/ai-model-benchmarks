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
//   ./art-pass.ps1           the real sheet, nano-banana, plus the cabinet art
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
import { encodePng, hslToRgb, hueOf, stubPng, ASPECT_RATIOS } from "./stubImage";
import {
  CHALLENGE_SLUG,
  RTP_MAX,
  RTP_MIN,
  SHEET_CELLS,
  SHEET_COLS,
  SHEET_PX,
  SHEET_ROWS,
  findPage,
  pageProblems,
  readSpec,
  section,
  simulate,
  validateSpec,
  type Cell,
  type Problem,
  type SimResult,
  type Spec,
} from "./atomicBandit";

const UTILITIES = "[local path]";

/**
 * The two generators, and why it is two.
 *
 * The symbol sheet is one image with a layout instruction in it — sixteen
 * objects, four rows of four, nothing bleeding between cells — and that is a
 * prompt-following job rather than a rendering job. Nano Banana does it; a
 * diffusion model given the same words draws a lovely poster with eleven blobs
 * on it. The cabinet pieces are backdrops and toppers with no layout to obey, so
 * they go to Z-Image Turbo at roughly a fiftieth of the price.
 */
const GENERATORS = {
  sheet: process.env.NANO_BANANA_FAL_SCRIPT ?? `${UTILITIES}\\generate_image_via_fal_ai_nano_banana.py`,
  cabinet: process.env.Z_IMAGE_FAL_SCRIPT ?? `${UTILITIES}\\generate_image.py`,
};

/** Longest edge of a cabinet piece. Backdrops sit behind a full-height cabinet. */
const CABINET_LONG_EDGE = 1536;

/** Anything larger than this in art/ came from an image model, not from staging. */
const STUB_MAX = 400_000;

// ─── Text ───────────────────────────────────────────────────────────────────

const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;
const pct = (n: number | null | undefined) => (typeof n === "number" ? `${n.toFixed(1)}%` : "—");

function slugify(model: string): string {
  return model.replace(/[^a-z0-9.-]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase();
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function cabinetSize(aspect: string): { width: number; height: number } {
  const ratio = ASPECT_RATIOS[aspect] ?? 9 / 16;
  const [w, h] =
    ratio >= 1 ? [CABINET_LONG_EDGE, CABINET_LONG_EDGE / ratio] : [CABINET_LONG_EDGE * ratio, CABINET_LONG_EDGE];
  const snap = (px: number) => Math.max(256, Math.ceil(px / 16) * 16);
  return { width: snap(w), height: snap(h) };
}

// ─── The stub sheet ─────────────────────────────────────────────────────────

/** 3x5 digits. Enough to paint a cell number, which is all a stub has to say. */
const DIGITS: Record<string, string[]> = {
  "0": ["111", "101", "101", "101", "111"],
  "1": ["010", "110", "010", "010", "111"],
  "2": ["111", "001", "111", "100", "111"],
  "3": ["111", "001", "111", "001", "111"],
  "4": ["101", "101", "111", "001", "001"],
  "5": ["111", "100", "111", "001", "111"],
  "6": ["111", "100", "111", "101", "111"],
  "7": ["111", "001", "001", "001", "001"],
  "8": ["111", "101", "111", "101", "111"],
  "9": ["111", "101", "111", "001", "111"],
};

/**
 * The stand-in contact sheet: sixteen flat cells at the real geometry, each one
 * a different hue with its cell number painted on it.
 *
 * The number is the load-bearing part. A machine that slices the sheet with its
 * rows and columns swapped, or that reads cell 0 from the bottom left, is
 * telling you so in the first second — and it would be invisible on the real
 * art, where sixteen unfamiliar objects in the wrong order look exactly like
 * sixteen unfamiliar objects in the right order.
 */
function stubSheet(cells: Cell[]): Buffer {
  const size = SHEET_PX;
  const cw = Math.floor(size / SHEET_COLS);
  const ch = Math.floor(size / SHEET_ROWS);
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(size * stride);
  // Opaque black everywhere first: that is what the real sheet's gutters are, and
  // a stub with transparent gutters would let a cabinet show through in a way the
  // finished art never will — which is exactly the compositing question the brief
  // makes the model solve. Same ground, stub or drawn.
  for (let y = 0; y < size; y++) {
    raw[y * stride] = 0; // filter: none
    for (let x = 0; x < size; x++) raw[y * stride + 1 + x * 4 + 3] = 255;
  }

  const put = (x: number, y: number, rgb: [number, number, number]) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const o = y * stride + 1 + x * 4;
    raw[o] = rgb[0];
    raw[o + 1] = rgb[1];
    raw[o + 2] = rgb[2];
    raw[o + 3] = 255;
  };

  const byCell = new Map(cells.filter((c) => Number.isInteger(c?.cell)).map((c) => [c.cell, c]));

  for (let i = 0; i < SHEET_CELLS; i++) {
    const cell = byCell.get(i);
    const col = i % SHEET_COLS;
    const row = Math.floor(i / SHEET_COLS);
    const x0 = col * cw;
    const y0 = row * ch;

    // Missing cells stay black, which is what the real sheet's background is —
    // so a machine short of sixteen symbols shows a hole rather than a color.
    const hue = cell ? hueOf(cell.id ?? String(i)) : 0;
    const sat = cell?.role === "wild" ? 0.9 : cell?.role === "scatter" ? 0.8 : 0.45;
    const fill = cell ? hslToRgb(hue, sat, cell.role === "pay" ? 0.34 : 0.44) : ([8, 8, 10] as [number, number, number]);
    const edge = cell ? hslToRgb(hue, sat, 0.7) : ([20, 20, 24] as [number, number, number]);
    const border = Math.round(ch * 0.02);
    const inset = Math.round(ch * 0.06);

    for (let y = y0 + inset; y < y0 + ch - inset; y++) {
      for (let x = x0 + inset; x < x0 + cw - inset; x++) {
        const onEdge =
          x - (x0 + inset) < border ||
          x0 + cw - inset - x <= border ||
          y - (y0 + inset) < border ||
          y0 + ch - inset - y <= border;
        put(x, y, onEdge ? edge : fill);
      }
    }

    // The cell number, centered, in a font three pixels wide.
    const label = String(i);
    const scale = Math.round(ch * 0.09);
    const glyphW = 3 * scale;
    const gap = scale;
    const textW = label.length * glyphW + (label.length - 1) * gap;
    let gx = x0 + Math.round((cw - textW) / 2);
    const gy = y0 + Math.round((ch - 5 * scale) / 2);
    for (const ch2 of label) {
      const glyph = DIGITS[ch2];
      if (glyph) {
        for (let gyi = 0; gyi < 5; gyi++) {
          for (let gxi = 0; gxi < 3; gxi++) {
            if (glyph[gyi]![gxi] !== "1") continue;
            for (let dy = 0; dy < scale; dy++) {
              for (let dx = 0; dx < scale; dx++) put(gx + gxi * scale + dx, gy + gyi * scale + dy, edge);
            }
          }
        }
      }
      gx += glyphW + gap;
    }
  }

  return encodePng(size, size, raw);
}

// ─── The image prompts ──────────────────────────────────────────────────────

/**
 * The sheet prompt: the model's sixteen descriptions inside the geometry the
 * brief promised them.
 *
 * The wrapper is written here rather than by the entrant on purpose. It is the
 * fixed part of the contract — the grid, the order, the flat black ground, the
 * "no lettering" that an image model otherwise adds unasked — and leaving it to
 * the model would measure who remembered to say "no text in the image" instead
 * of who chose sixteen good objects.
 */
function sheetPrompt(spec: Spec | null): string {
  const cells = spec?.sheet?.cells ?? [];
  const byCell = new Map(cells.filter((c) => Number.isInteger(c?.cell)).map((c) => [c.cell, c]));

  const lines: string[] = [];
  for (let row = 0; row < SHEET_ROWS; row++) {
    lines.push(`Row ${row + 1}${row === 0 ? " (top)" : row === SHEET_ROWS - 1 ? " (bottom)" : ""}, left to right:`);
    for (let col = 0; col < SHEET_COLS; col++) {
      const i = row * SHEET_COLS + col;
      const cell = byCell.get(i);
      lines.push(
        `  ${i + 1}. ${cell?.prompt?.replace(/\s+/g, " ").trim() || "an empty cell — nothing at all, flat black"}`
      );
    }
  }

  return [
    `A 4x4 contact sheet of sixteen slot machine symbols, arranged as four rows of four, on a pure flat black background.`,
    ``,
    `Each symbol is a single object, centered in its own cell of the grid, all sixteen at the same scale, with generous even margins so nothing touches or overlaps a neighboring cell. No grid lines, no borders, no frames, no cell dividers, no text, no lettering, no numbers, no captions, no logos, no watermark, no shadows falling into neighboring cells. Even lighting across the whole sheet.`,
    ``,
    `Style, applied identically to all sixteen: ${spec?.sheet?.style?.replace(/\s+/g, " ").trim() || "1950s science fiction pulp illustration, airbrushed chrome, saturated color, even studio lighting"}`,
    ``,
    `The sixteen symbols:`,
    ...lines,
  ].join("\n");
}

function sheetRequest(spec: Spec | null, stageDir: string): string {
  return JSON.stringify(
    {
      model: "2",
      prompt: sheetPrompt(spec),
      aspect_ratio: "1:1",
      resolution: "2K",
      num_images: 1,
      output_format: "png",
      output_dir: stageDir,
      filename_prefix: "symbols",
      save_metadata: true,
    },
    null,
    2
  );
}

/** The same prompt through Z-Image Turbo: pennies, and no grid discipline at all. */
function sheetDraftRequest(spec: Spec | null, stageDir: string): string {
  return JSON.stringify(
    {
      prompt: sheetPrompt(spec),
      image_size: { width: 1024, height: 1024 },
      num_inference_steps: 8,
      num_images: 1,
      output_format: "png",
      fal_model: "fal-ai/z-image/turbo",
      output_dir: stageDir,
      filename_prefix: "symbols",
      save_metadata: true,
    },
    null,
    2
  );
}

function cabinetRequest(art: { id: string; aspect: string; prompt: string }, style: string, stageDir: string): string {
  const { width, height } = cabinetSize(art.aspect);
  return JSON.stringify(
    {
      prompt: `${art.prompt.replace(/\s+/g, " ").trim()}\n\nStyle: ${style.replace(/\s+/g, " ").trim()}\n\nNo text, no lettering, no numbers, no watermark.`,
      image_size: { width, height },
      num_inference_steps: 8,
      num_images: 1,
      output_format: "png",
      fal_model: "fal-ai/z-image/turbo",
      output_dir: stageDir,
      filename_prefix: art.id,
      save_metadata: true,
    },
    null,
    2
  );
}

// ─── The art pass ───────────────────────────────────────────────────────────

function artPassScript(cabinet: { id: string }[]): string {
  // Single-quoted paths: PowerShell escapes with a backtick, not a backslash, so
  // a Windows path goes in verbatim and a `$` in a directory name cannot expand.
  const psPath = (p: string) => `'${p.replace(/'/g, "''")}'`;

  const calls = cabinet
    .map((art) => `Invoke-Art -Id '${art.id}' -Request '${art.id}.json' -Gen $GEN_CABINET`)
    .join("\n");

  return `# Generated by pnpm stage-the-atomic-bandit. Draws the art this machine was written around.
#
#   ./art-pass.ps1              draw whatever is still a stub
#   ./art-pass.ps1 -Force       redraw everything, stub or not
#   ./art-pass.ps1 -Only symbols
#   ./art-pass.ps1 -Draft       the sheet through Z-Image Turbo instead: pennies
#   ./art-pass.ps1 -Model pro   the sheet through nano-banana-pro instead of nano-banana-2
#
# WHAT THE DRAFT PASS IS FOR: proving the round trip before paying for it. The
# prompt goes out, a square PNG comes back, it lands on the filename the page
# expects, and the machine renders something that is not a stub. Cents, seconds.
#
# WHAT IT CANNOT TELL YOU: whether the grid is right. Z-Image will not lay out
# sixteen cells and is not being asked to seriously — a draft sheet is sixteen
# ideas in a pile, and every symbol on the reels will be a slice of the wrong
# thing. That is expected. Only the real pass answers the layout question.
#
# A stub is exactly the file the stager wrote. Anything in art/ bigger than
# STUB_MAX came from an image model, so a re-run skips what it already drew
# without keeping a manifest of its own; a drafted file is marked in _art so the
# real pass draws over it rather than mistaking it for finished art.

param(
  [switch]$Force,
  [switch]$Draft,
  [string]$Only = '',
  [ValidateSet('lite', '2', 'pro')]
  [string]$Model = '2',
  [int]$Attempts = 3
)
$ErrorActionPreference = "Stop"

$GEN_SHEET   = ${psPath(GENERATORS.sheet)}
$GEN_CABINET = ${psPath(GENERATORS.cabinet)}
$ART      = Join-Path $PSScriptRoot "art"
$STAGE    = Join-Path $PSScriptRoot "_art"
$STUB_MAX = ${STUB_MAX}
$only = if ($Only) { $Only -split "," | ForEach-Object { $_.Trim() } } else { @() }

if (-not $env:FAL_KEY) { Write-Warning "FAL_KEY is not set in this shell — both generators need it." }
if (-not (Test-Path $GEN_SHEET)) { throw "generator not found: $GEN_SHEET" }
New-Item -ItemType Directory -Force -Path $ART | Out-Null

function Invoke-Art {
  param([string]$Id, [string]$Request, [string]$Gen, [string[]]$Extra = @())

  if ($only.Count -and ($only -notcontains $Id)) { return }

  $target = Join-Path $ART ($Id + ".png")
  $mark   = Join-Path $STAGE ($Id + ".draft")
  $drawn  = (Test-Path $target) -and ((Get-Item $target).Length -gt $STUB_MAX)
  # The marker is a claim about $target. If that file is a stub again — restaging
  # rewrites them — the claim is stale and this is not a drafted asset.
  $drafted = $drawn -and (Test-Path $mark)

  if (-not $Force) {
    if ($Draft -and $drafted) { Write-Host "  skip  $Id (already drafted)" -ForegroundColor DarkGray; return }
    if ($drawn -and -not $drafted) {
      $why = if ($Draft) { 'real art here — -Force to draft over it' } else { 'already drawn' }
      Write-Host "  skip  $Id ($why)" -ForegroundColor DarkGray
      return
    }
  }

  Write-Host ("  " + $(if ($Draft) { "draft" } else { "draw " }) + " $Id") -ForegroundColor Cyan
  $req = Join-Path $STAGE $Request

  for ($try = 1; $try -le $Attempts; $try++) {
    uv run $Gen --input $req @Extra
    # A native command's failure does not trip $ErrorActionPreference, so without
    # this the next line reports a missing PNG and buries the real error.
    if ($LASTEXITCODE -eq 0) { break }
    if ($try -eq $Attempts) {
      throw "$Id : the generator exited $LASTEXITCODE, $Attempts times. Its output is above. Re-run this script to resume — finished art is skipped."
    }
    $wait = 15 * $try
    Write-Host "        exited $LASTEXITCODE — retrying in $wait seconds ($try/$Attempts)" -ForegroundColor Yellow
    Start-Sleep -Seconds $wait
  }

  $newest = Get-ChildItem -Path $STAGE -Filter ($Id + "_*.png") -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (-not $newest) { throw "$Id : the generator succeeded but left no PNG in _art. Re-run this script to resume." }
  Move-Item -Force $newest.FullName $target

  if ($Draft) { Set-Content -Path $mark -Value ("drafted " + (Get-Date -Format s)) }
  elseif (Test-Path $mark) { Remove-Item $mark }
}

if ($Draft) {
  Write-Host "draft pass — Z-Image Turbo. Cheap, and it will not lay out a 4x4 grid." -ForegroundColor Yellow
  Invoke-Art -Id 'symbols' -Request 'symbols-draft.json' -Gen $GEN_CABINET
} else {
  Invoke-Art -Id 'symbols' -Request 'symbols.json' -Gen $GEN_SHEET -Extra @('--model', $Model)
}

${calls || "# no cabinet art was ordered by this machine's math sheet"}

Write-Host ""
Write-Host "Open index.html. If the reels show the wrong objects, the sheet is sliced wrong," -ForegroundColor DarkGray
Write-Host "not drawn wrong — restage and check the numbered stub before blaming the art." -ForegroundColor DarkGray
`;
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
    fs.writeFileSync(path.join(artDir, "symbols.png"), stubSheet(c.spec?.sheet?.cells ?? []));
    fs.writeFileSync(path.join(stageDir, "symbols.json"), sheetRequest(c.spec, stageDir), "utf8");
    fs.writeFileSync(path.join(stageDir, "symbols-draft.json"), sheetDraftRequest(c.spec, stageDir), "utf8");

    const cabinet = (c.spec?.cabinet ?? []).filter((a) => a && typeof a.id === "string" && a.prompt);
    for (const art of cabinet) {
      const { width, height } = cabinetSize(art.aspect);
      fs.writeFileSync(path.join(artDir, `${art.id}.png`), stubPng(width, height, art.id, "bg"));
      fs.writeFileSync(
        path.join(stageDir, `${art.id}.json`),
        cabinetRequest(art, c.spec?.sheet?.style ?? "", stageDir),
        "utf8"
      );
    }

    fs.writeFileSync(path.join(dir, "art-pass.ps1"), artPassScript(cabinet), "utf8");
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
