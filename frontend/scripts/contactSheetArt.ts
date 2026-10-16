// The contact-sheet art pipeline, shared by every challenge that asks a model to
// write image prompts instead of drawing.
//
// The pattern, once, so it does not have to be re-invented per challenge:
//
//   1. The model returns a manifest of cell descriptions and a style paragraph.
//   2. **This file writes the geometry** — the grid, the cell order, the flat
//      black ground, the "no lettering" an image model otherwise adds unasked.
//      The model never writes that part, which is what makes a round comparable:
//      every sheet comes back the same shape, so one model's art drops straight
//      into another model's page.
//   3. Staging paints a numbered stub sheet at the real geometry, so the thing
//      runs before a cent is spent and a mis-sliced sheet is obvious in the
//      first second — the numbers come up in the wrong order.
//   4. `art-pass.ps1` draws the real one.
//
// Proven on the-atomic-bandit, 2026-08-25: sixteen cells at 2K through
// nano-banana-2, in the declared order, one style, no text in the image.

import { encodePng, hslToRgb, hueOf, ASPECT_RATIOS } from "./stubImage";

const UTILITIES = "[local path]";

/**
 * The two generators, and why it is two.
 *
 * A contact sheet is one image with a layout instruction in it — N objects, R
 * rows of C, nothing bleeding between cells — which is a prompt-following job
 * rather than a rendering job. Nano Banana does it; a diffusion model given the
 * same words draws a lovely poster with eleven blobs on it. Extra art (a
 * backdrop, a topper, a table) has no layout to obey, so it goes to Z-Image
 * Turbo at roughly a fiftieth of the price.
 */
export const GENERATORS = {
  sheet: process.env.NANO_BANANA_FAL_SCRIPT ?? `${UTILITIES}\\generate_image_via_fal_ai_nano_banana.py`,
  extra: process.env.Z_IMAGE_FAL_SCRIPT ?? `${UTILITIES}\\generate_image.py`,
};

/** Anything larger than this in art/ came from an image model, not from staging. */
export const STUB_MAX = 400_000;

/** Longest edge of a piece of extra art. */
const EXTRA_LONG_EDGE = 1536;

export type Grid = { cols: number; rows: number; px: number };
export type SheetCell = { cell: number; id: string; role?: string; prompt?: string };
export type ExtraArt = { id: string; aspect: string; prompt: string };

export function extraSize(aspect: string, fallback = 9 / 16): { width: number; height: number } {
  const ratio = ASPECT_RATIOS[aspect] ?? fallback;
  const [w, h] = ratio >= 1 ? [EXTRA_LONG_EDGE, EXTRA_LONG_EDGE / ratio] : [EXTRA_LONG_EDGE * ratio, EXTRA_LONG_EDGE];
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

/** Roles that get a louder cell, so the special ones are findable on the stub. */
const ACCENTED = new Set(["wild", "scatter", "back", "joker"]);

/**
 * The stand-in contact sheet: flat cells at the real geometry, each one a
 * different hue with its cell number painted on it.
 *
 * The number is the load-bearing part. A page that slices the sheet with its
 * rows and columns swapped, or that reads cell 0 from the bottom left, is
 * telling you so in the first second — and it would be invisible on the real
 * art, where unfamiliar objects in the wrong order look exactly like unfamiliar
 * objects in the right order.
 */
export function stubSheet(cells: SheetCell[], grid: Grid): Buffer {
  const { cols, rows, px: size } = grid;
  const count = cols * rows;
  const cw = Math.floor(size / cols);
  const ch = Math.floor(size / rows);
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(size * stride);

  // Opaque black everywhere first: that is what the real sheet's gutters are, and
  // a stub with transparent gutters would let a page show through in a way the
  // finished art never will — which is exactly the compositing question these
  // challenges make the model solve. Same ground, stub or drawn.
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

  for (let i = 0; i < count; i++) {
    const cell = byCell.get(i);
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x0 = col * cw;
    const y0 = row * ch;

    // Missing cells stay black, which is what the real sheet's background is —
    // so a manifest short of a cell shows a hole rather than a color.
    const loud = ACCENTED.has(cell?.role ?? "");
    const hue = cell ? hueOf(cell.id ?? String(i)) : 0;
    const sat = loud ? 0.85 : 0.45;
    const fill = cell ? hslToRgb(hue, sat, loud ? 0.44 : 0.34) : ([8, 8, 10] as [number, number, number]);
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
    for (const digit of label) {
      const glyph = DIGITS[digit];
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

export type SheetPromptOptions = {
  grid: Grid;
  /** "sixteen slot machine symbols" — what the sheet is a sheet of. */
  subject: string;
  /** "Each symbol is a single object" — the sentence the shared rules finish. */
  itemRule: string;
  /** "The sixteen symbols:" — the label above the cell list. */
  listLabel: string;
  /** The model's style paragraph, and what to say if it did not write one. */
  style?: string;
  defaultStyle: string;
  /** What to ask for in a cell the manifest never described. */
  emptyCell?: string;
};

/**
 * The model's cell descriptions inside the geometry the brief promised them.
 *
 * The wrapper is written here rather than by the entrant on purpose. It is the
 * fixed part of the contract, and leaving it to the model would measure who
 * remembered to say "no text in the image" instead of who chose good subjects.
 */
/**
 * Counts as words, because the sheet prompt that came back on the grid first
 * time said "four rows of four" and image models are known to read a spelled-out
 * count more reliably than a numeral. Falls back to the digits past sixteen.
 */
const NUMBER_WORDS = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight",
  "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
];

function word(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

export function sheetPrompt(cells: SheetCell[], opts: SheetPromptOptions): string {
  const { cols, rows } = opts.grid;
  const byCell = new Map(cells.filter((c) => Number.isInteger(c?.cell)).map((c) => [c.cell, c]));

  const lines: string[] = [];
  for (let row = 0; row < rows; row++) {
    lines.push(`Row ${row + 1}${row === 0 ? " (top)" : row === rows - 1 ? " (bottom)" : ""}, left to right:`);
    for (let col = 0; col < cols; col++) {
      const i = row * cols + col;
      const cell = byCell.get(i);
      lines.push(
        `  ${i + 1}. ${cell?.prompt?.replace(/\s+/g, " ").trim() || opts.emptyCell || "an empty cell — nothing at all, flat black"}`
      );
    }
  }

  return [
    `A ${cols}x${rows} contact sheet of ${opts.subject}, arranged as ${word(rows)} rows of ${word(cols)}, on a pure flat black background.`,
    ``,
    `${opts.itemRule}, centered in its own cell of the grid, all ${word(cols * rows)} at the same scale, with generous even margins so nothing touches or overlaps a neighboring cell. No grid lines, no borders, no frames, no cell dividers, no text, no lettering, no numbers, no captions, no logos, no watermark, no shadows falling into neighboring cells. Even lighting across the whole sheet.`,
    ``,
    `Style, applied identically to all of them: ${opts.style?.replace(/\s+/g, " ").trim() || opts.defaultStyle}`,
    ``,
    `${opts.listLabel}`,
    ...lines,
  ].join("\n");
}

/** Nano Banana 2 at 2K, square. The sheet. */
export function sheetRequest(prompt: string, stageDir: string, prefix: string): string {
  return JSON.stringify(
    {
      model: "2",
      prompt,
      aspect_ratio: "1:1",
      resolution: "2K",
      num_images: 1,
      output_format: "png",
      output_dir: stageDir,
      filename_prefix: prefix,
      save_metadata: true,
    },
    null,
    2
  );
}

/**
 * The sheet through Muse Image, $0.01 flat. Tested 2026-10-16 on a staged
 * the-atomic-bandit prompt: sixteen separate objects, four rows of four, flat
 * black, no lettering — the grid held. It returns 1600x1600 and takes no pixel
 * size, so the art pass upscales it to the staged geometry (see `sheetPx`).
 * Goes through generate_image.py, the same script as the extra art.
 */
export function sheetMuseRequest(prompt: string, stageDir: string, prefix: string): string {
  return JSON.stringify(
    {
      model: "muse",
      prompt,
      aspect_ratio: "1:1",
      num_images: 1,
      output_format: "png",
      output_dir: stageDir,
      filename_prefix: prefix,
      save_metadata: true,
    },
    null,
    2
  );
}

/** The same prompt through Z-Image Turbo: pennies, and no grid discipline at all. */
export function sheetDraftRequest(prompt: string, stageDir: string, prefix: string): string {
  return JSON.stringify(
    {
      prompt,
      image_size: { width: 1024, height: 1024 },
      num_inference_steps: 8,
      num_images: 1,
      output_format: "png",
      fal_model: "fal-ai/z-image/turbo",
      output_dir: stageDir,
      filename_prefix: prefix,
      save_metadata: true,
    },
    null,
    2
  );
}

export function extraRequest(art: ExtraArt, style: string, stageDir: string): string {
  const { width, height } = extraSize(art.aspect);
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

export type ArtPassOptions = {
  /** The sheet's filename stem, e.g. `symbols` → art/symbols.png. */
  sheetId: string;
  /** Optional extra art, drawn through Z-Image. */
  extras: { id: string }[];
  /** What this sheet is, one array element per line of the script's header. */
  what: string[];
  /** What a wrongly sliced sheet looks like, printed at the end of the pass. */
  closing: string;
  /**
   * The sheet's default generator. "muse" needs `<sheetId>-muse.json` staged
   * (sheetMuseRequest) and `sheetPx`; the nano-banana tiers stay reachable with -Model.
   */
  sheetModel?: "muse" | "lite" | "2" | "pro";
  /** Square edge the page slices; a Muse sheet is upscaled to it with ffmpeg. */
  sheetPx?: number;
};

export function artPassScript(opts: ArtPassOptions): string {
  // Single-quoted paths: PowerShell escapes with a backtick, not a backslash, so
  // a Windows path goes in verbatim and a `$` in a directory name cannot expand.
  const psPath = (p: string) => `'${p.replace(/'/g, "''")}'`;

  const calls = opts.extras
    .map((art) => `Invoke-Art -Id '${art.id}' -Request '${art.id}.json' -Gen $GEN_EXTRA`)
    .join("\n");

  const what = opts.what.map((line) => `# ${line}`).join("\n");
  const sheetModel = opts.sheetModel ?? "2";
  const sheetPx = opts.sheetPx ?? 0;

  return `# Generated by the stager. Draws the art this page was written around.
#
#   ./art-pass.ps1              draw whatever is still a stub
#   ./art-pass.ps1 -Force       redraw everything, stub or not
#   ./art-pass.ps1 -Only ${opts.sheetId}
#   ./art-pass.ps1 -Draft       the sheet through Z-Image Turbo instead: pennies
#   ./art-pass.ps1 -Model pro   the sheet through nano-banana-pro (also: 2, lite, muse)
#
# This script's sheet default: ${sheetModel}${sheetModel === "muse" ? ` (Muse Image, $0.01, upscaled to ${sheetPx}px with ffmpeg)` : ""}.
#
${what}
#
# WHAT THE DRAFT PASS IS FOR: proving the round trip before paying for it. The
# prompt goes out, a square PNG comes back, it lands on the filename the page
# expects, and the page renders something that is not a stub. Cents, seconds.
#
# WHAT IT CANNOT TELL YOU: whether the grid is right. Z-Image will not lay out a
# contact sheet and is not being asked to seriously — a draft sheet is a pile of
# ideas, and every cell will be a slice of the wrong thing. That is expected.
# Only the real pass answers the layout question.
#
# A stub is exactly the file the stager wrote. Anything in art/ bigger than
# STUB_MAX came from an image model, so a re-run skips what it already drew
# without keeping a manifest of its own; a drafted file is marked in _art so the
# real pass draws over it rather than mistaking it for finished art.

param(
  [switch]$Force,
  [switch]$Draft,
  [string]$Only = '',
  [ValidateSet('muse', 'lite', '2', 'pro')]
  [string]$Model = '${sheetModel}',
  [int]$Attempts = 3
)
$ErrorActionPreference = "Stop"

$GEN_SHEET = ${psPath(GENERATORS.sheet)}
$GEN_EXTRA = ${psPath(GENERATORS.extra)}
$ART      = Join-Path $PSScriptRoot "art"
$STAGE    = Join-Path $PSScriptRoot "_art"
$STUB_MAX = ${STUB_MAX}
$SHEET_PX = ${sheetPx}
$only = if ($Only) { $Only -split "," | ForEach-Object { $_.Trim() } } else { @() }

if (-not $env:FAL_KEY) { Write-Warning "FAL_KEY is not set in this shell — both generators need it." }
if (-not (Test-Path $GEN_SHEET)) { throw "generator not found: $GEN_SHEET" }
New-Item -ItemType Directory -Force -Path $ART | Out-Null

function Invoke-Art {
  param([string]$Id, [string]$Request, [string]$Gen, [string[]]$Extra = @(), [int]$Resize = 0)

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
  if ($Resize -gt 0) {
    # The page slices the sheet at the staged geometry; a generator that cannot
    # take a pixel size is scaled to it here, not left for the page to misread.
    $scaled = Join-Path $STAGE ($Id + "_scaled.png")
    ffmpeg -v error -y -i $newest.FullName -vf "scale=$($Resize):$($Resize):flags=lanczos" $scaled
    if ($LASTEXITCODE -ne 0) { throw "$Id : ffmpeg could not scale the sheet to $Resize px. The original is in _art." }
    Move-Item -Force $scaled $target
  } else {
    Move-Item -Force $newest.FullName $target
  }

  if ($Draft) { Set-Content -Path $mark -Value ("drafted " + (Get-Date -Format s)) }
  elseif (Test-Path $mark) { Remove-Item $mark }
}

if ($Draft) {
  Write-Host "draft pass — Z-Image Turbo. Cheap, and it will not lay out a contact sheet." -ForegroundColor Yellow
  Invoke-Art -Id '${opts.sheetId}' -Request '${opts.sheetId}-draft.json' -Gen $GEN_EXTRA
} elseif ($Model -eq 'muse') {
  Invoke-Art -Id '${opts.sheetId}' -Request '${opts.sheetId}-muse.json' -Gen $GEN_EXTRA -Resize $SHEET_PX
} else {
  Invoke-Art -Id '${opts.sheetId}' -Request '${opts.sheetId}.json' -Gen $GEN_SHEET -Extra @('--model', $Model)
}

${calls || "# no extra art was ordered by this manifest"}

Write-Host ""
Write-Host "${opts.closing}" -ForegroundColor DarkGray
`;
}
