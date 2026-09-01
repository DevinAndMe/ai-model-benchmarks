// Take the-eve-protocol out of the database and put it on disk as Ren'Py
// projects you can actually run.
//
//   pnpm stage-visual-novel                        # the latest arena round
//   pnpm stage-visual-novel -- --session <id>      # one arena round
//   pnpm stage-visual-novel -- --run <runId>       # one run
//   pnpm stage-visual-novel -- --all               # every completed run
//   pnpm stage-visual-novel -- --out <dir>         # where to write (default _visual-novels/)
//   pnpm stage-visual-novel -- --template <dir>    # a Ren'Py project to copy as the shell
//   pnpm stage-visual-novel -- --challenge <slug>  # which Ren'Py challenge (default the-eve-protocol)
//
// ─── Why this exists ────────────────────────────────────────────────────────
//
// A code challenge whose answer is a single HTML file gets previewed in the
// arena and opened full-size in a tab. A Ren'Py script gets neither: it needs a
// Python runtime, an SDK and a project directory, and until it has all three it
// is a column of text. Doing that by hand for five models is five rounds of
// copy, paste, save, create project, drop file, hunt for the missing image.
//
// So: one command, five directories, every one of them runnable *before* a
// single image has been generated. That last part is the whole trick. Every
// asset in the model's manifest is written out first as a flat colored stub at
// the exact right aspect, under the exact filename the script expects, so the
// film plays immediately as moving rectangles. You find out whether the ATL
// timing was designed or defaulted in ninety seconds, for free, and only then
// decide whether it is worth paying to draw.
//
// The art pass then overwrites those stubs in place, at the same paths. The
// model's script is never rewritten — not once, not by anything here. It is the
// artifact, it is what gets scored, and a staging tool that edits it is a
// staging tool that scores itself.
//
// ─── The order of operations ────────────────────────────────────────────────
//
//   1. pnpm check-the-eve-protocol      envelope: do the script and manifest agree
//   2. pnpm stage-visual-novel          projects on disk, stub art in place
//   3. renpy <project> lint             the real verdict, with a line number
//   4. renpy <project>                  watch it with stubs — timing, pacing, the choice
//   5. ./art-pass.ps1                   generate the real images over the stubs
//   6. renpy <project>                  watch it for real

import fs from "fs";
import path from "path";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { findScript, findManifest, readManifest, challengeArg, type Asset } from "./eveProtocol";
import { stubPng, stubSize, ASPECT_RATIOS, STAGE_HEIGHT } from "./stubImage";

// Rebound from `--challenge` in main(): the staging is identical for any
// Ren'Py challenge, only the rows it pulls out of the database differ.
let CHALLENGE_SLUG = "the-eve-protocol";
let CHALLENGE_TITLE = "The Eve Protocol";

const UTILITIES = "[local path]";

/**
 * The image generators the art pass shells out to.
 *
 * The real one is nano-banana-2, and it is the only one that can take a
 * reference image — which is to say the only one that can answer the half of
 * this challenge about keeping one face across fourteen pictures.
 *
 * The draft ones are Z-Image Turbo, at roughly a fiftieth of the price and a
 * few seconds a frame. They exist because the expensive question ("is this film
 * worth drawing") should not be answered with the expensive model: a draft pass
 * proves the manifest parses, the aspects are right, the filenames line up and
 * every prompt survives a round trip, for pocket change. They are text-to-image
 * only, so `ref` is dropped and consistency is NOT what a draft pass tests.
 */
const GENERATORS = {
  final: process.env.NANO_BANANA_SCRIPT ?? `${UTILITIES}\\generate_image_via_replicate_nano_banana.py`,
  draftReplicate: process.env.Z_IMAGE_REPLICATE_SCRIPT ?? `${UTILITIES}\\generate_image_via_replicate_z_image_turbo.py`,
  draftFal: process.env.Z_IMAGE_FAL_SCRIPT ?? `${UTILITIES}\\generate_image.py`,
};

/**
 * The size a draft frame is generated at: the manifest's aspect, longest side
 * matching the project's, both sides on a multiple of 16 because that is what a
 * diffusion model wants. Decided here rather than in either generator so both
 * routes draw the same shape, and so the number is visible in the script that
 * uses it.
 *
 * It has to be the project's long edge and not a comfortable 1280, because
 * Ren'Py draws a scene image at its native pixel size inside the virtual
 * resolution and does not scale it up to fit. A 1344x768 background in a
 * 1920x1080 project covers seventy percent of the screen and leaves the rest
 * as bare window — which reads as a checkerboard in a screenshot with an alpha
 * channel and as a black L-shape while playing. That is exactly what happened
 * when the template moved to 1080p and this constant did not follow it.
 *
 * Over-filling is free and under-filling is a visible defect, so round up: at
 * 16:9 this asks for 1920x1088 rather than 1920x1080, eight pixels of overscan
 * and a ratio 0.7% off, because 1080 is not a multiple of 16 and a short frame
 * would show the floor.
 *
 * ─── Why the long edge is not enough ────────────────────────────────────────
 *
 * "Over-filling is free" is true of a background and false of a sprite, and
 * sizing everything to the long edge quietly assumed otherwise. At 9:16 that
 * asks for 1088x1920 — a figure nearly twice the height of the window, anchored
 * at `yalign 1.0`, so it is drawn from the boots up and runs off the top of the
 * screen. You get a coat and no head. Every drafted portrait sprite had this,
 * across every round, while the stubs beside them were correct: `stubSize`
 * fits the 1080-tall window and this did not follow it.
 *
 * So the window is a box, not an edge. Landscape fills it and may overhang by
 * the quantum; portrait fits inside its height and lets the width fall where
 * the ratio puts it.
 */
const PROJECT_WIDTH = 1920;
const PROJECT_HEIGHT = STAGE_HEIGHT;
const DRAFT_QUANTUM = 16;

export function draftSize(aspect: string): { width: number; height: number } {
  const ratio = ASPECT_RATIOS[aspect] ?? 16 / 9;
  // The largest frame with this ratio that still covers the window's width
  // (landscape) or sits inside its height (portrait).
  const height = ratio >= 1 ? Math.max(PROJECT_HEIGHT, PROJECT_WIDTH / ratio) : PROJECT_HEIGHT;
  const snap = (px: number) => Math.max(256, Math.ceil(px / DRAFT_QUANTUM) * DRAFT_QUANTUM);
  return { width: snap(height * ratio), height: snap(height) };
}

// ─── Files ──────────────────────────────────────────────────────────────────

function fileSafe(part: string): string {
  return part
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function copyTree(from: string, to: string, skip: (rel: string) => boolean, rel = ""): void {
  for (const entry of fs.readdirSync(path.join(from, rel), { withFileTypes: true })) {
    const next = path.join(rel, entry.name);
    if (skip(next.replace(/\\/g, "/"))) continue;
    const src = path.join(from, next);
    const dst = path.join(to, next);
    if (entry.isDirectory()) {
      fs.mkdirSync(dst, { recursive: true });
      copyTree(from, to, skip, next);
    } else if (entry.isFile()) {
      fs.copyFileSync(src, dst);
    }
  }
}

/**
 * Move a finished film out of the way instead of stubbing over it.
 *
 * Re-staging rewrites every image as a flat stub, which is correct for a
 * project that has never been drawn and destructive for one that has: an art
 * pass costs money and minutes, and the second staging of a round silently
 * spent both. Any project holding real art is renamed into `_archive/` first,
 * so restaging the same round as many times as you like never loses a version.
 *
 * Real art is anything over the stub ceiling. A stub is a few hundred bytes of
 * flat color; nothing a generator returns comes close.
 */
const STUB_CEILING = 256 * 1024;

function archiveDrawn(dir: string, slug: string): void {
  const imagesDir = path.join(dir, "game", "images");
  if (!fs.existsSync(imagesDir)) return;

  const drawn = fs
    .readdirSync(imagesDir)
    .filter((f) => f.endsWith(".png"))
    .filter((f) => fs.statSync(path.join(imagesDir, f)).size > STUB_CEILING);
  if (!drawn.length) return;

  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+$/, "").replace("T", "-");
  const archive = path.join(dir, "..", "_archive");
  fs.mkdirSync(archive, { recursive: true });
  const dest = path.join(archive, `${slug}-${stamp}`);
  try {
    fs.renameSync(dir, dest);
  } catch (e) {
    // Windows will not rename a directory another process has open, and the
    // process that has it open is almost always Ren'Py playing the film you are
    // about to restage. Refusing is correct — the alternative is stubbing over
    // art that cannot be moved out of the way first — so say which project and
    // why, rather than printing a rename traceback.
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "EPERM" || code === "EBUSY" || code === "ENOTEMPTY") {
      console.error(
        `
✗ ${slug}: cannot archive the drawn art — the directory is open in another process.` +
          `
  Close Ren'Py (and any file manager or editor sitting in that folder) and run this again.` +
          `
  Nothing was changed: ${drawn.length} drawn image(s) are still where they were.
`
      );
      process.exit(1);
    }
    throw e;
  }
  console.log(`    archived ${drawn.length} drawn image(s) → _archive/${path.basename(dest)}`);
}

/**
 * The per-asset request file. The generator takes every argument from JSON,
 * which is the only sane way to pass a two-hundred-word prompt full of commas
 * and quotes through a shell.
 */
function requestJson(asset: Asset, style: string, stageDir: string, imagesDir: string): string {
  const prompt = style ? `${asset.prompt}\n\n${style}` : asset.prompt;
  return JSON.stringify(
    {
      _asset: asset.id,
      _kind: asset.kind,
      prompt,
      image_input: asset.ref ? [path.join(imagesDir, `${asset.ref}.png`)] : [],
      aspect_ratio: asset.aspect,
      output_format: "png",
      num_images: 1,
      output_dir: stageDir,
      filename_prefix: asset.id,
      save_metadata: true,
      // nano-banana-2's `resolution` defaults to "1K", which comes back as
      // 1376x768 at 16:9 — well under the 1920x1080 window, so Ren'Py draws it
      // small and leaves bare window around it. The draft path never hit this
      // because it sends explicit pixels; the real pass sends only an aspect
      // and inherited Replicate's default. Ask for 2K and fit it afterwards.
      // Ignored by the draft generators, which read width/height from argv.
      extra_input: { resolution: "2K" },
    },
    null,
    2
  );
}

export function artPassScript(assets: Asset[], hasRefs: boolean): string {
  // Single-quoted, because PowerShell does not escape with backslashes — it
  // escapes with a backtick — so a Windows path goes in verbatim and `$` in a
  // directory name cannot expand. Only a literal quote needs doubling.
  const psPath = (p: string) => `'${p.replace(/'/g, "''")}'`;

  const lines: string[] = [];
  lines.push("# Generated by pnpm stage-visual-novel. Overwrites the stub art with the real thing.");
  lines.push("#");
  lines.push("#   ./art-pass.ps1            generate every asset that is still a stub");
  lines.push("#   ./art-pass.ps1 -Force     regenerate everything, stubs or not");
  lines.push("#   ./art-pass.ps1 -Only bg_openplan,eve_tired");
  lines.push("#");
  lines.push("#   ./art-pass.ps1 -Draft           the same pass, drawn cheap (Z-Image Turbo)");
  lines.push("#   ./art-pass.ps1 -Draft -Via fal  ditto, through fal.ai instead of Replicate");
  lines.push("#");
  lines.push("#   ./art-pass.ps1 -DelaySeconds 11  pace it, for a throttled Replicate account");
  lines.push("#");
  lines.push("# A failed asset is retried (-Attempts, default 4) with a growing wait, because");
  lines.push("# the failure you actually get is a 429: Replicate cuts an account with less");
  lines.push("# than $5 of credit to six predictions a minute with a burst of ONE, and a plain");
  lines.push("# loop over a dozen prompts then dies on its second call. If you are seeing a");
  lines.push("# retry at every asset, -DelaySeconds is the cheaper way to pay that toll.");
  lines.push("#");
  lines.push("# WHAT A DRAFT PASS IS FOR: proving the pipeline before paying for it. Every");
  lines.push("# prompt makes a round trip, every aspect comes back the shape the manifest");
  lines.push("# asked for, every file lands on the name the script declares — for cents,");
  lines.push("# in a couple of minutes. Watch it, then decide whether to spend the real");
  lines.push("# money on this model's film.");
  lines.push("#");
  lines.push("# WHAT IT CANNOT TELL YOU: Z-Image Turbo is text-to-image only. A `ref` is");
  lines.push("# dropped, so a draft pass is exactly the run where the protagonist changes");
  lines.push("# person between panels — that proves nothing about the consistency plan.");
  lines.push("# Only the real pass does.");
  lines.push("#");
  lines.push("# Drafts are marked in _art/<id>.draft, so the real pass draws over them");
  lines.push("# rather than mistaking them for finished art, and a second draft pass");
  lines.push("# leaves them alone. Neither pass overwrites the other's work without -Force.");
  lines.push("#");
  lines.push("# Assets generate in manifest order because a `ref` asset is handed the");
  lines.push("# finished PNG of the asset it references — which has to exist first.");
  lines.push("");
  lines.push("param(");
  lines.push("  [switch]$Force,");
  lines.push("  [string]$Only = '',");
  lines.push("  [switch]$Draft,");
  lines.push("  [ValidateSet('replicate', 'fal')]");
  lines.push("  [string]$Via = 'replicate',");
  lines.push("  # Seconds to wait between assets. Replicate throttles a low-credit account to");
  lines.push("  # six predictions a minute with a burst of one, and a failed call still costs");
  lines.push("  # a round trip — -DelaySeconds 11 is cheaper than being retried at every asset.");
  lines.push("  [int]$DelaySeconds = 0,");
  lines.push("  [int]$Attempts = 4");
  lines.push(")");
  lines.push('$ErrorActionPreference = "Stop"');
  lines.push("");
  lines.push(`$GEN_FINAL          = ${psPath(GENERATORS.final)}`);
  lines.push(`$GEN_DRAFT_REPLICATE = ${psPath(GENERATORS.draftReplicate)}`);
  lines.push(`$GEN_DRAFT_FAL      = ${psPath(GENERATORS.draftFal)}`);
  lines.push('$IMAGES = Join-Path $PSScriptRoot "game\\images"');
  lines.push('$STAGE  = Join-Path $PSScriptRoot "_art"');
  lines.push('$only = if ($Only) { $Only -split "," | ForEach-Object { $_.Trim() } } else { @() }');
  lines.push("");
  lines.push("if ($Draft) {");
  lines.push("  $GEN = if ($Via -eq 'fal') { $GEN_DRAFT_FAL } else { $GEN_DRAFT_REPLICATE }");
  lines.push("  $KEY = if ($Via -eq 'fal') { 'FAL_KEY' } else { 'REPLICATE_API_TOKEN' }");
  // No backticks in a double-quoted PowerShell string: it escapes with them, so
  // a literal `ref` would interpolate as a carriage return.
  lines.push('  Write-Host "draft pass — Z-Image Turbo via $Via. Cheap, and blind to references." -ForegroundColor Yellow');
  lines.push("} else {");
  lines.push("  $GEN = $GEN_FINAL");
  lines.push("  $KEY = 'REPLICATE_API_TOKEN'");
  lines.push("}");
  lines.push('if (-not (Test-Path "env:$KEY")) { Write-Warning "$KEY is not set in this shell." }');
  lines.push('if (-not (Test-Path $GEN)) { throw "generator not found: $GEN" }');
  lines.push('New-Item -ItemType Directory -Force -Path $STAGE | Out-Null');
  lines.push("");
  lines.push("# A stub is exactly the file staging wrote. Anything larger came from an image");
  lines.push("# model — and the .draft marker says which one, so a re-run skips what it");
  lines.push("# already did without keeping a manifest of its own.");
  lines.push("$STUB_MAX = 262144");
  lines.push("$ATTEMPTS = [Math]::Max(1, $Attempts)");
  lines.push("");
  lines.push("function Invoke-Asset {");
  lines.push("  param([string]$Id, [string]$Aspect, [int]$Width, [int]$Height)");
  lines.push("  if ($only.Count -and ($only -notcontains $Id)) { return }");
  lines.push("  $target  = Join-Path $IMAGES \"$Id.png\"");
  lines.push("  $mark    = Join-Path $STAGE  \"$Id.draft\"");
  lines.push("  $drawn   = (Test-Path $target) -and ((Get-Item $target).Length -gt $STUB_MAX)");
  lines.push("  # The marker is a claim about $target. If that file is a stub again — restaging");
  lines.push("  # rewrites them — the claim is stale, and this is not a drafted asset.");
  lines.push("  $drafted = $drawn -and (Test-Path $mark)");
  lines.push("");
  lines.push("  if (-not $Force) {");
  lines.push("    if ($Draft -and $drafted) {");
  lines.push('      Write-Host "  skip  $Id (already drafted)" -ForegroundColor DarkGray');
  lines.push("      return");
  lines.push("    }");
  lines.push("    if ($drawn -and -not $drafted) {");
  lines.push("      $why = if ($Draft) { 'real art here — -Force to draft over it' } else { 'already drawn' }");
  lines.push('      Write-Host "  skip  $Id ($why)" -ForegroundColor DarkGray');
  lines.push("      return");
  lines.push("    }");
  lines.push("  }");
  lines.push("");
  lines.push("  $what = if ($Draft) { 'draft' } else { 'draw ' }");
  lines.push('  Write-Host "  $what $Id  ($Aspect)" -ForegroundColor Cyan');
  lines.push('  $req = Join-Path $STAGE "$Id.json"');
  lines.push("");
  lines.push("  for ($try = 1; $try -le $ATTEMPTS; $try++) {");
  lines.push("    # The request file is the same one either way. What differs is that neither");
  lines.push("    # draft model reads the aspect_ratio key, so the size goes in as pixels —");
  lines.push("    # computed once by the stager, from the aspect the manifest asked for.");
  lines.push("    if ($Draft -and $Via -eq 'fal') {");
  lines.push('      uv run $GEN --input $req --image-size "${Width}x${Height}"');
  lines.push("    } elseif ($Draft) {");
  lines.push("      uv run $GEN --input $req --width $Width --height $Height");
  lines.push("    } else {");
  lines.push("      uv run $GEN --input $req");
  lines.push("    }");
  // A native command's failure does not trip $ErrorActionPreference, so without
  // this the next line reports a missing file and buries the actual error the
  // generator printed — which is usually a rate limit worth waiting out.
  lines.push("    if ($LASTEXITCODE -eq 0) { break }");
  lines.push("    if ($try -eq $ATTEMPTS) {");
  lines.push('      throw "$Id : the generator exited $LASTEXITCODE, $ATTEMPTS times. Its output is above. Re-run this script to resume — finished assets are skipped."');
  lines.push("    }");
  lines.push("    $wait = 15 * $try");
  lines.push('    Write-Host "        exited $LASTEXITCODE — retrying in ${wait}s ($try/$ATTEMPTS)" -ForegroundColor Yellow');
  lines.push("    Start-Sleep -Seconds $wait");
  lines.push("  }");
  lines.push("");
  lines.push('  $newest = Get-ChildItem -Path $STAGE -Filter "${Id}_*.png" -ErrorAction SilentlyContinue |');
  lines.push("    Sort-Object LastWriteTime -Descending | Select-Object -First 1");
  lines.push('  if (-not $newest) { throw "$Id : the generator succeeded but left no PNG in _art. Re-run this script to resume." }');
  lines.push("  Move-Item -Force $newest.FullName $target");
  lines.push("  if ($Draft) {");
  lines.push('    Set-Content -Path $mark -Value "drafted $(Get-Date -Format s) via $Via"');
  lines.push("  } else {");
  lines.push("    Remove-Item $mark -ErrorAction SilentlyContinue");
  lines.push("  }");
  lines.push('  Write-Host "        -> game/images/$Id.png" -ForegroundColor DarkGray');
  lines.push("  # Only after a draw. Skipped assets cost nothing and should not be paced.");
  lines.push("  if ($DelaySeconds -gt 0) { Start-Sleep -Seconds $DelaySeconds }");
  lines.push("}");
  lines.push("");
  if (hasRefs) {
    lines.push("# Assets marked (ref) are handed a finished sibling as a visual reference —");
    lines.push("# the model's answer to keeping one face across a dozen images. A draft pass");
    lines.push("# ignores every one of them.");
    lines.push("");
  }
  for (const a of assets) {
    const { width, height } = draftSize(a.aspect);
    lines.push(
      `Invoke-Asset -Id "${a.id}" -Aspect "${a.aspect}" -Width ${width} -Height ${height}${a.ref ? `   # ref: ${a.ref}` : ""}`
    );
  }
  lines.push("");
  lines.push('Write-Host ""');
  lines.push('Write-Host "Art pass done. Now: renpy $PSScriptRoot" -ForegroundColor Green');
  lines.push("");
  return lines.join("\n");
}

// ─── Staging one run ────────────────────────────────────────────────────────

type Staged = {
  model: string;
  dir: string;
  assets: number;
  refs: number;
  stubs: number;
  problems: string[];
};

/**
 * Take the template's name off the copy.
 *
 * The template is an eve-protocol project cloned wholesale, so every staged
 * film inherited its identity — and `config.name` is what Ren'Py puts in the
 * window title and across the main menu. A rosebud-2045 round therefore said
 * "The Eve Protocol" on screen, which is wrong in the one place it is most
 * visible: a recording.
 *
 * The viewing note has the same cause and is worse, because it is a path rather
 * than a name: the template's copy pointed at the grok film it was made from,
 * so every model in every round handed you the same wrong project to open. Keep
 * the SDK path it was written with, repoint it at this one.
 */
export function rebrand(dir: string, title: string, slug: string): void {
  const options = path.join(dir, "game", "options.rpy");
  if (fs.existsSync(options)) {
    const before = fs.readFileSync(options, "utf8");
    const after = before
      .replace(/^(\s*define\s+config\.name\s*=\s*_\()"(?:[^"\\]|\\.)*"(\s*\))/m, `$1${JSON.stringify(title)}$2`)
      .replace(/^(\s*define\s+build\.name\s*=\s*)"(?:[^"\\]|\\.)*"/m, `$1${JSON.stringify(slug)}`);
    if (after !== before) fs.writeFileSync(options, after, "utf8");
  }

  const note = path.join(dir, "view-finished-novel.txt");
  if (fs.existsSync(note)) {
    const exe = /^\s*(\S.*?renpy\.exe)\s/i.exec(fs.readFileSync(note, "utf8"))?.[1];
    if (exe) fs.writeFileSync(note, `${exe} "${dir}"\n`, "utf8");
  }
}

function stage(
  outDir: string,
  model: string,
  runId: string,
  response: string,
  template: string | null,
  index: number
): Staged | null {
  const { script } = findScript(response);
  if (!script) {
    console.log(`  ✗ ${model} — no Ren'Py script in the answer, nothing to stage`);
    return null;
  }

  const slug = fileSafe(model) || `model-${index}`;
  const dir = path.join(outDir, slug);
  const gameDir = path.join(dir, "game");
  const imagesDir = path.join(gameDir, "images");
  const stageDir = path.join(dir, "_art");

  archiveDrawn(dir, slug);

  if (template) {
    // Everything the launcher generated — options.rpy, gui.rpy, the fonts — minus
    // anything we are about to write ourselves.
    fs.mkdirSync(dir, { recursive: true });
    copyTree(template, dir, (rel) => rel === "game/script.rpy" || rel.startsWith("game/images") || rel.startsWith("game/cache"));
    rebrand(dir, CHALLENGE_TITLE, CHALLENGE_SLUG);
  }

  fs.mkdirSync(imagesDir, { recursive: true });
  fs.mkdirSync(stageDir, { recursive: true });

  // The model's file, byte for byte, plus a trailing newline. Nothing else.
  fs.writeFileSync(path.join(gameDir, "script.rpy"), script.text.replace(/\s*$/, "") + "\n", "utf8");

  const manifest = findManifest(response);
  const art = manifest ? readManifest(manifest) : null;
  const assets = art?.assets.filter((a) => a.id) ?? [];
  const problems = art?.problems ?? ["no art manifest in the answer"];

  fs.writeFileSync(
    path.join(dir, "art-manifest.json"),
    JSON.stringify({ model, runId, style: art?.style ?? "", assets }, null, 2) + "\n",
    "utf8"
  );

  let stubs = 0;
  for (const a of assets) {
    const { width, height } = stubSize(a.aspect);
    fs.writeFileSync(path.join(imagesDir, `${a.id}.png`), stubPng(width, height, a.id, a.kind));
    fs.writeFileSync(path.join(stageDir, `${a.id}.json`), requestJson(a, art?.style ?? "", stageDir, imagesDir) + "\n", "utf8");
    // The marker describes the file we just replaced with a stub, so it is no
    // longer true — leave it and the next draft pass skips a stub as "already
    // drafted".
    fs.rmSync(path.join(stageDir, `${a.id}.draft`), { force: true });
    stubs += 1;
  }

  const refs = assets.filter((a) => a.ref).length;
  if (assets.length) fs.writeFileSync(path.join(dir, "art-pass.ps1"), artPassScript(assets, refs > 0), "utf8");

  const notes = [
    `# ${model}`,
    "",
    `- run \`${runId}\``,
    `- ${script.text.split("\n").length} lines of Ren'Py, ${assets.length} assets (${refs} using a reference)`,
    script.truncated ? "- **the answer was cut off mid-script** — this file is not complete" : "",
    problems.length ? `- manifest problems: ${problems.length}` : "",
    "",
    "```",
    `renpy "${dir}" lint`,
    `renpy "${dir}"`,
    `${path.join(dir, "art-pass.ps1")} -Draft   # cheap Z-Image Turbo pass, cents`,
    `${path.join(dir, "art-pass.ps1")}          # the real one, nano-banana-2`,
    "```",
    "",
    "A draft pass proves the manifest round-trips and shows you the film in rough color for pocket",
    `change. It is blind to \`ref\`, so it says nothing about whether this model's consistency plan works${
      refs ? ` — and ${refs} of these assets are built on one` : ""
    }.`,
    "",
    ...(problems.length ? ["## Manifest problems", "", ...problems.map((p) => `- ${p}`), ""] : []),
    "## Stub legend",
    "",
    "Each stub is a flat color derived from its own id, cut to the aspect the manifest asked for.",
    "Sprites are a standing band with transparent margins; backgrounds fill the frame.",
    "",
    ...assets.map((a) => `- \`${a.id}\` — ${a.kind}, ${a.aspect}${a.ref ? `, ref \`${a.ref}\`` : ""}`),
    "",
  ]
    .filter((l) => l !== "")
    .join("\n");
  fs.writeFileSync(path.join(dir, "NOTES.md"), notes + "\n", "utf8");

  return { model, dir, assets: assets.length, refs, stubs, problems };
}

// ─── Main ───────────────────────────────────────────────────────────────────

async function main() {
  const argv = process.argv.slice(2);
  const arg = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };

  CHALLENGE_SLUG = challengeArg(argv);
  CHALLENGE_TITLE = CHALLENGE_SLUG;

  const dbUrl = process.env.DATABASE_URL ?? `file:${path.join(__dirname, "..", "dev.db")}`;
  const prisma = new PrismaClient({ adapter: new PrismaLibSql({ url: dbUrl }) });

  const challenge = await prisma.challenge.findUnique({ where: { slug: CHALLENGE_SLUG } });
  if (!challenge) {
    console.error(`✗ no challenge with slug "${CHALLENGE_SLUG}" — run pnpm create-challenges challenge-defs/code-probes.json first`);
    await prisma.$disconnect();
    process.exit(1);
  }
  CHALLENGE_TITLE = challenge.title;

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
      await prisma.$disconnect();
      return;
    }
    wantSession = latest.arenaSessionId;
  }

  const runs = await prisma.run.findMany({
    where: {
      challengeId: challenge.id,
      status: "completed",
      ...(wantRun ? { id: wantRun } : {}),
      ...(wantSession ? { arenaSessionId: wantSession } : {}),
    },
    include: { turns: { where: { turnNumber: 1 }, take: 1 } },
    orderBy: { createdAt: "asc" },
  });
  await prisma.$disconnect();

  if (!runs.length) {
    console.log("No completed runs matched — try --all.");
    return;
  }

  const label = wantSession ? fileSafe(wantSession) : wantRun ? fileSafe(wantRun) : "all";
  const outDir = path.resolve(arg("--out") ?? path.join(__dirname, "..", "_visual-novels", label));

  const template = arg("--template") ? path.resolve(arg("--template")!) : null;
  if (template && !fs.existsSync(path.join(template, "game"))) {
    console.error(`✗ --template ${template} does not look like a Ren'Py project (no game/ directory)`);
    process.exit(1);
  }

  fs.mkdirSync(outDir, { recursive: true });
  console.log(`\n═══ staging ${runs.length} run(s) → ${outDir}\n`);
  if (!template) {
    console.log("  No --template given: writing game/ payloads only. Point --template at a project");
    console.log("  you made once with the Ren'Py launcher to get complete, runnable directories.\n");
  }

  const staged: Staged[] = [];
  runs.forEach((run, i) => {
    const s = stage(outDir, run.model, run.id, run.turns[0]?.response ?? "", template, i);
    if (!s) return;
    staged.push(s);
    const warn = s.problems.length ? `  ⚠ ${s.problems.length} manifest problem(s)` : "";
    console.log(`  ✓ ${s.model.padEnd(34)} ${String(s.assets).padStart(2)} assets, ${s.refs} ref${warn}`);
  });

  const readme = [
    `# the-eve-protocol — ${label}`,
    "",
    `Staged ${staged.length} project(s) from ${runs.length} run(s).`,
    template ? `Shell copied from \`${template}\`.` : "**No template** — these hold `game/` payloads only, not complete projects.",
    "",
    "Every image is a stub: a flat color at the right aspect, under the filename the script expects.",
    "The film runs *now*, before a cent is spent on art. Watch it that way first — moving rectangles",
    "are the honest way to see whether the timing was designed or defaulted.",
    "",
    "## Per project",
    "",
    "```",
    "renpy <project> lint            # does it parse — the real verdict, with a line number",
    "renpy <project>                 # watch it with stubs",
    "<project>/art-pass.ps1 -Draft   # rough art for cents, to prove the manifest round-trips",
    "<project>/art-pass.ps1          # the real images, over the stubs or over the drafts",
    "renpy <project>                 # watch it for real",
    "```",
    "",
    "The draft pass is Z-Image Turbo — seconds a frame, cents a film, and text-to-image only. It cannot",
    "hand a sprite its reference image, so it is the pass where the protagonist changes person between",
    "panels no matter how good the consistency plan is. Judge that on the real pass and only there.",
    "",
    "## What is here",
    "",
    ...staged.map((s) => `- \`${path.basename(s.dir)}\` — ${s.model}, ${s.assets} assets${s.refs ? `, ${s.refs} referenced` : ""}${s.problems.length ? ` ⚠ ${s.problems.length} manifest problem(s)` : ""}`),
    "",
    "The scripts are the models' own bytes and nothing here has edited them. If one fails to lint,",
    "that is the finding — write down the line number before you fix anything.",
    "",
  ].join("\n");
  fs.writeFileSync(path.join(outDir, "README.md"), readme, "utf8");

  console.log(`\n  ${staged.reduce((n, s) => n + s.stubs, 0)} stub images written. Nothing has been drawn yet.`);
  console.log(`\n  Next:  renpy "${staged[0]?.dir ?? outDir}" lint\n`);
}

// Guarded so the probe/test path can import artPassScript without staging anything.
if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
