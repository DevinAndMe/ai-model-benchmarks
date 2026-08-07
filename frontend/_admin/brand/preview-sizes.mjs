// =============================================================================
// HOW TO RUN — from johanna-benchmarks/frontend:
//     node _admin/brand/preview-sizes.mjs \
//       _admin/brand/podium.svg _admin/brand/podium-16.svg out.png
//
// Drops a figure-only source onto the near-black tile and renders it at the
// sizes a browser tab actually uses, magnified so the pixel grid is visible.
// This is the check to run before shipping a redraw: the mark that looks
// elegant at 128px is usually the one that turns to mud at 16px. That is
// exactly why podium-16.svg exists — compare the two as rows.
// =============================================================================

import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";

// This app is outside the otr monorepo and installs with pnpm, so sharp is not
// a local dependency — adding one would churn pnpm-lock.yaml, which Vercel
// installs with --frozen-lockfile. Borrow the monorepo's hoisted copy instead.
// _admin/ never ships, so the absolute path is harmless.
const require = createRequire("[local path]");
const sharp = require("sharp");

const args = process.argv.slice(2);
if (args.length < 2) {
  console.error("usage: node preview-sizes.mjs <source.svg> [more.svg ...] <output.png>");
  process.exit(1);
}
const files = args.slice(0, -1);
const out = args[args.length - 1];

const INK = "#09090b";
const SIZES = [16, 20, 32, 48, 128];
const SCALE = 3;
const PAD = 10;
const CELL = 128 * SCALE + PAD * 2;

const body = (file) =>
  readFileSync(file, "utf8")
    .replace(/^[\s\S]*?<svg[^>]*>/, "")
    .replace(/<\/svg>\s*$/, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();

const tile = (b) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
<rect x="0" y="0" width="64" height="64" rx="14" fill="${INK}"/>
${b}
</svg>`;

const composites = [];
for (let r = 0; r < files.length; r++) {
  const svg = Buffer.from(tile(body(files[r])));
  let x = 0;
  for (const size of SIZES) {
    const small = await sharp(svg, { density: 512 }).resize(size, size).png().toBuffer();
    // Nearest-neighbour, so what you see is the pixels the browser would get.
    const up = await sharp(small)
      .resize(128 * SCALE, 128 * SCALE, { kernel: "nearest" })
      .png()
      .toBuffer();
    composites.push({ input: up, left: x + PAD, top: r * CELL + PAD });
    x += CELL;
  }
}

await sharp({
  create: {
    width: CELL * SIZES.length,
    height: CELL * files.length,
    channels: 4,
    background: { r: 0x2a, g: 0x2c, b: 0x30, alpha: 1 },
  },
})
  .composite(composites)
  .png()
  .toFile(out);

console.log(`wrote ${out}`);
console.log("rows:", files.map((f) => path.basename(f)).join(", "));
console.log("cols:", SIZES.join("px, ") + "px");
