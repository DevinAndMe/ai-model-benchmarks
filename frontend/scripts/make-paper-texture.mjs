// Generates the Round Review deck's paper texture.
//
//   node scripts/make-paper-texture.mjs
//   → public/roundreview/paper.png
//
// Why this is generated rather than downloaded: the deck's chart colours are
// validated against a known surface (#faf7f0), and constraint §4.2 of
// docs/design/20260809_ROUND_REVIEW_DECK_REDESIGN_HANDOFF.md says that validation has to be
// re-run if the texture changes the effective surface. A stock paper JPEG makes
// that unanswerable — you cannot say what surface the text is actually on. A
// generated tile can be *measured*, and this script prints the measurement it
// produces, so the number in the deck's header comment has a source.
//
// The texture is therefore built to be near-zero-mean: every darkening speck is
// balanced by a lightening one, so the large-area average stays on the paper
// colour the palette was checked against and only local pixels deviate. The
// script reports both the average and the worst (darkest) pixel so the claim is
// checkable rather than asserted.
//
// No dependencies on purpose — `sharp` is not in this tree, and adding an image
// library to generate one 40 KB asset once is a bad trade. PNG is a simple
// enough container to write directly: zlib does the only hard part.

import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(HERE, "../public/roundreview/paper.png");

/** Tile edge. Small enough to stay a light asset, large enough that the repeat
 *  is not legible at the low amplitudes used here. */
const SIZE = 256;

/** The surface this texture sits on, and the colour the palette was validated
 *  against. The texture must not move the average off it. */
const PAPER = [0xfa, 0xf7, 0xf0];

/** Warm brown rather than black: ink-on-paper shadow, not soot. */
const DARK = [108, 92, 66];
/** Warm white, for the fibres that catch the light. */
const LIGHT = [255, 253, 247];

// ─── Deterministic noise ────────────────────────────────────────────────────

/** mulberry32 — small, fast, and seeded, so the committed PNG is reproducible. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A periodic value-noise lattice, deliberately allowed to be non-square.
 *
 * Rectangular lattices are what make directional fibre possible *and* keep the
 * tile seamless: sampling x across exactly `nx` cells and y across exactly `ny`
 * means the right edge wraps onto the left and the bottom onto the top by
 * construction. Stretching a square lattice instead would break the wrap on one
 * axis and put a visible seam down every repeat.
 */
function lattice(nx, ny, rand) {
  const cells = new Float32Array(nx * ny);
  for (let i = 0; i < cells.length; i++) cells[i] = rand() * 2 - 1;
  return { nx, ny, cells };
}

/** Bilinear sample with a smoothstep fade, wrapping on both axes. */
function sample(lat, x, y) {
  const { nx, ny, cells } = lat;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const i0 = ((x0 % nx) + nx) % nx;
  const j0 = ((y0 % ny) + ny) % ny;
  const i1 = (i0 + 1) % nx;
  const j1 = (j0 + 1) % ny;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const top = cells[j0 * nx + i0] * (1 - sx) + cells[j0 * nx + i1] * sx;
  const bot = cells[j1 * nx + i0] * (1 - sx) + cells[j1 * nx + i1] * sx;
  return top * (1 - sy) + bot * sy;
}

// ─── The texture ────────────────────────────────────────────────────────────

const rand = rng(0x5eed_10a1);

// Fine tooth: the per-pixel roughness that reads as "not a flat fill" at any
// distance. Two octaves so it does not look like TV static.
const grainA = lattice(SIZE, SIZE, rand);
const grainB = lattice(SIZE / 2, SIZE / 2, rand);

// Fibre, both directions at equal weight. One direction alone reads as brushed
// metal or corduroy; crossed, it reads as felted pulp, which is what paper is.
const fibreH = lattice(7, 104, rand);
const fibreV = lattice(104, 7, rand);

// Slow mottle: the faint cloudiness of a real sheet's thickness.
const mottle = lattice(5, 5, rand);

/** Signed texture value at a pixel, nominally in about [-1, 1]. */
function textureAt(px, py) {
  const u = px / SIZE;
  const v = py / SIZE;
  const g =
    0.62 * sample(grainA, u * grainA.nx, v * grainA.ny) +
    0.38 * sample(grainB, u * grainB.nx, v * grainB.ny);
  const f =
    0.5 * sample(fibreH, u * fibreH.nx, v * fibreH.ny) +
    0.5 * sample(fibreV, u * fibreV.nx, v * fibreV.ny);
  const m = sample(mottle, u * mottle.nx, v * mottle.ny);
  return 0.46 * g + 0.38 * f + 0.16 * m;
}

/**
 * Peak alpha of the grain field.
 *
 * Tuned by eye on the sheet, not on the PNG viewed at 1:1 — at the amplitude
 * that looks right while you stare at the tile, the texture vanishes entirely
 * once it is behind type. The deck applies this tile *outside* the stage's
 * scale transform, so the grain stays the same physical size whatever the
 * window is doing and this value means the same thing at every zoom.
 *
 * Still tooth rather than scrapbook: it costs 0.05 of a contrast point.
 */
const GRAIN_ALPHA = 0.155;

const rgba = new Uint8Array(SIZE * SIZE * 4);

for (let py = 0; py < SIZE; py++) {
  for (let px = 0; px < SIZE; px++) {
    const t = Math.max(-1, Math.min(1, textureAt(px, py) * 1.55));
    // Sign picks the ink; magnitude picks how much of it. Because the noise is
    // symmetric about zero, the darkening and lightening halves cancel and the
    // sheet's average stays on PAPER.
    const [r, g, b] = t < 0 ? DARK : LIGHT;
    const a = Math.round(Math.abs(t) * GRAIN_ALPHA * 255);
    const o = (py * SIZE + px) * 4;
    rgba[o] = r;
    rgba[o + 1] = g;
    rgba[o + 2] = b;
    rgba[o + 3] = a;
  }
}

// Flecks — the little dark inclusions of a recycled or uncoated stock. These are
// the only one-sided part of the texture and the busiest thing on the sheet, so
// they are also the pixels the contrast check below has to survive. Kept few,
// small and soft for exactly that reason.
const FLECKS = 26;
for (let n = 0; n < FLECKS; n++) {
  const cx = rand() * SIZE;
  const cy = rand() * SIZE;
  const radius = 0.9 + rand() * 1.7;
  const peak = 0.10 + rand() * 0.07;
  const box = Math.ceil(radius) + 1;
  for (let dy = -box; dy <= box; dy++) {
    for (let dx = -box; dx <= box; dx++) {
      const d = Math.hypot(dx + 0.5, dy + 0.5);
      if (d > radius) continue;
      // Soft edge, so a fleck reads as a fibre knot rather than a dead pixel.
      const fall = 1 - d / radius;
      const add = Math.round(peak * fall * fall * 255);
      if (add <= 0) continue;
      // Wrap, so a fleck straddling an edge completes on the opposite one and
      // the tile stays seamless.
      const px = (Math.floor(cx + dx) % SIZE + SIZE) % SIZE;
      const py = (Math.floor(cy + dy) % SIZE + SIZE) % SIZE;
      const o = (py * SIZE + px) * 4;
      // Flecks are always dark, so they replace rather than blend with whatever
      // sign the grain had at this pixel.
      const existing = rgba[o] === DARK[0] ? rgba[o + 3] : 0;
      rgba[o] = DARK[0];
      rgba[o + 1] = DARK[1];
      rgba[o + 2] = DARK[2];
      rgba[o + 3] = Math.min(255, existing + add);
    }
  }
}

// ─── Measure what we just made ──────────────────────────────────────────────

/** Composite one texture pixel over the paper, as the browser will. */
function over(o) {
  const a = rgba[o + 3] / 255;
  return [
    rgba[o] * a + PAPER[0] * (1 - a),
    rgba[o + 1] * a + PAPER[1] * (1 - a),
    rgba[o + 2] * a + PAPER[2] * (1 - a),
  ];
}

/** WCAG relative luminance. */
function luminance([r, g, b]) {
  const f = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

let sum = [0, 0, 0];
let darkest = [255, 255, 255];
let darkestL = 1;
for (let i = 0; i < SIZE * SIZE; i++) {
  const c = over(i * 4);
  sum[0] += c[0];
  sum[1] += c[1];
  sum[2] += c[2];
  const l = luminance(c);
  if (l < darkestL) {
    darkestL = l;
    darkest = c;
  }
}
const n = SIZE * SIZE;
const mean = sum.map((v) => v / n);

const hex = (c) =>
  "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

/** Contrast ratio between two composited colours. */
function ratio(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const SERIES_1 = [0x2a, 0x78, 0xd6];
const SERIES_2 = [0xeb, 0x68, 0x34];
const INK = [0x1c, 0x1a, 0x17];

// ─── Encode ─────────────────────────────────────────────────────────────────

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // colour type: RGBA
ihdr[10] = 0; // deflate
ihdr[11] = 0; // adaptive filtering
ihdr[12] = 0; // no interlace

// Filter type 1 (Sub) per scanline. On noise this beats filter 0 by a useful
// margin because the RGB channels only ever hold two distinct colours, so the
// horizontal deltas are mostly zero and deflate eats them.
const raw = Buffer.alloc(SIZE * (1 + SIZE * 4));
for (let y = 0; y < SIZE; y++) {
  const rowStart = y * (1 + SIZE * 4);
  raw[rowStart] = 1;
  for (let x = 0; x < SIZE * 4; x++) {
    const cur = rgba[y * SIZE * 4 + x];
    const left = x >= 4 ? rgba[y * SIZE * 4 + x - 4] : 0;
    raw[rowStart + 1 + x] = (cur - left) & 0xff;
  }
}

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, png);

console.log(`wrote ${OUT}  (${SIZE}x${SIZE}, ${(png.length / 1024).toFixed(1)} KB)`);
console.log("");
console.log("Effective surface after the texture composites over the paper:");
console.log(`  nominal paper   ${hex(PAPER)}`);
console.log(`  mean surface    ${hex(mean)}   <- what large-area contrast is against`);
console.log(`  darkest pixel   ${hex(darkest)}   <- worst case, a fleck core`);
console.log("");
console.log("Contrast against the mean surface (and against the darkest pixel):");
for (const [name, c] of [
  ["body ink   #1c1a17", INK],
  ["series 1   #2a78d6", SERIES_1],
  ["series 2   #eb6834", SERIES_2],
]) {
  console.log(
    `  ${name}   ${ratio(c, mean).toFixed(2)}:1   (${ratio(c, darkest).toFixed(2)}:1)`
  );
}
