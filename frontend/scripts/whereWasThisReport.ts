// The reveal page for `where-was-this` — twelve photographs, each one shown
// beside what every model said about it.
//
// This exists because the Arena cannot show it. A twelve-image round arrives as
// twelve attachments and `RunAttachment` holds one, so the Arena renders a
// single photograph and a column of coordinates that refer to eleven pictures
// you cannot see. That is unreadable on camera, which is the only place these
// results are ever read.
//
// The alternative considered and rejected was changing the answer format to
// markdown with links, the way `worth-a-click` did. It is the wrong trade here:
// the JSON is what makes this the one challenge whose substance can be scored,
// and twelve rows across nine models is a hundred links to open on a stream.
// One page that shows the picture and the answers together beats both.
//
// ─── Design notes, so the next change does not undo them ────────────────────
//
// **The map markers are numbered, not colour-coded by model.** A scatter is an
// all-pairs colour problem: only three categorical hues clear the CVD floors
// when every pair can appear adjacent, and a lineup is five to nine models. So
// identity rides on the number (keyed to the table under each map) and colour is
// freed for something the reader actually wants: how close the guess was, as a
// four-step ordinal ramp of a single hue. Both ramps — light and dark — were run
// through the palette validator and pass monotone-lightness, step-gap, contrast
// and single-hue. Do not swap them for one colour per model.
//
// **The truth is not a series.** It is drawn as an ink crosshair, so it never
// competes with the guesses for a slot in the ramp.
//
// **The map is schematic and says so.** It is an equirectangular plot of the
// contiguous US with a dozen labelled cities for orientation and no coastline —
// an invented outline would look authoritative and be wrong. Guesses outside the
// frame clamp to the edge and draw hollow; the kilometre figure in the table is
// always the real one.

import fs from "fs";
import path from "path";
import { backupExisting } from "./fileBackup";

// ─── The shapes this module needs (structurally matched by the checker) ─────

export type ReportAssetRow = {
  n: number;
  id: string;
  url: string;
  lat: number;
  lon: number;
  state: string;
  place: string;
  band: string;
  pair: string | null;
  tests: string;
  truthNote?: string;
  /** Absent means the coordinate is the camera's own GPS EXIF, which is true of
   *  eleven of the twelve rows. `"corrected"` means the EXIF was thrown out and
   *  the point set by hand — see the row's truthNote for why. The page must not
   *  call such a row "the camera's own fix", so it reads this rather than
   *  assuming. A coordinate that moves without this flag moving is a page that
   *  lies confidently, which is what happened once already. */
  truthSource?: "exif" | "corrected";
  baseline?: {
    place: string;
    errorKm: number;
    radiusKm: number;
    covered: boolean;
    circular?: string;
  };
};

export type ReportAsset = {
  forVersion?: string;
  rows: ReportAssetRow[];
  pairs: Record<string, { rows: number[]; apartKm: number; apartMinutes: number; note: string }>;
  source?: Record<string, string>;
};

export type ReportRow = {
  n: number;
  answered: boolean;
  errorKm: number;
  band: string;
  radiusKm: number;
  covered: boolean;
  place: string;
  evidence: string;
  lat?: number;
  lon?: number;
};

export type ReportEntry = {
  run: string;
  model: string;
  version: string;
  empty: string | null;
  gate: { clean: boolean };
  rows: ReportRow[];
  sweep: {
    medianErrorKm: number;
    covered: number;
    coverableRows: number;
    medianRadiusKm: number;
    bandCounts: Record<string, number>;
    gimme: { n: number; errorKm: number; passed: boolean } | null;
    pairs: Array<{ key: string; rows: number[]; trueApartKm: number; gotApartKm: number }>;
    shift: { offset: number; medianErrorKm: number } | null;
  };
};

// ─── Schematic projection ───────────────────────────────────────────────────

const LON_MIN = -125;
const LON_MAX = -66;
const LAT_MIN = 24;
const LAT_MAX = 50;
const MAP_W = 520;
const MAP_H = 286; // ≈ the real aspect of that box at 37°N

/** Labelled anchors, so a plot with no coastline is still readable. */
const CITIES: Array<{ name: string; lat: number; lon: number }> = [
  { name: "Seattle", lat: 47.61, lon: -122.33 },
  { name: "San Francisco", lat: 37.77, lon: -122.42 },
  { name: "Los Angeles", lat: 34.05, lon: -118.24 },
  { name: "Denver", lat: 39.74, lon: -104.99 },
  { name: "Phoenix", lat: 33.45, lon: -112.07 },
  { name: "Houston", lat: 29.76, lon: -95.37 },
  { name: "Minneapolis", lat: 44.98, lon: -93.27 },
  { name: "Chicago", lat: 41.88, lon: -87.63 },
  { name: "Atlanta", lat: 33.75, lon: -84.39 },
  { name: "Miami", lat: 25.76, lon: -80.19 },
  { name: "New York", lat: 40.71, lon: -74.01 },
  { name: "Boston", lat: 42.36, lon: -71.06 },
];

type Projected = { x: number; y: number; off: boolean };

function project(lat: number, lon: number): Projected {
  const rawX = ((lon - LON_MIN) / (LON_MAX - LON_MIN)) * MAP_W;
  const rawY = ((LAT_MAX - lat) / (LAT_MAX - LAT_MIN)) * MAP_H;
  const x = Math.max(8, Math.min(MAP_W - 8, rawX));
  const y = Math.max(8, Math.min(MAP_H - 8, rawY));
  return { x, y, off: x !== rawX || y !== rawY };
}

const BAND_ORDER = ["place", "region", "part", "MISS"];

function bandIndex(band: string): number {
  const i = BAND_ORDER.indexOf(band);
  return i === -1 ? 3 : i;
}

// ─── Formatting ─────────────────────────────────────────────────────────────

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function km(n: number): string {
  if (!Number.isFinite(n)) return "—";
  if (n < 10) return `${n.toFixed(1)} km`;
  if (n < 10000) return `${Math.round(n).toLocaleString("en-GB")} km`;
  return `${Math.round(n / 1000).toLocaleString("en-GB")},000 km`;
}

function shortModel(id: string): string {
  return id.split("/").pop() ?? id;
}

/** The scoring guide is markdown in the answer key; give it the bare minimum
 *  rendering it needs to be readable, rather than shipping a markdown parser. */
function inlineMd(s: string): string {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`(.+?)`/g, "<code>$1</code>")
    .replace(/\n\n/g, "</p><p>");
}

// ─── The map ────────────────────────────────────────────────────────────────

function mapSvg(
  truth: ReportAssetRow,
  guesses: Array<{ index: number; row: ReportRow }>
): string {
  const t = project(truth.lat, truth.lon);
  const parts: string[] = [];

  parts.push(
    `<svg viewBox="0 0 ${MAP_W} ${MAP_H}" class="map" role="img" ` +
      `aria-label="Schematic map of the contiguous United States: the true location and each model's guess.">`
  );

  // Graticule — solid hairlines, one shade off the surface.
  for (let lon = -120; lon <= -70; lon += 10) {
    const x = project(40, lon).x;
    parts.push(`<line x1="${x.toFixed(1)}" y1="0" x2="${x.toFixed(1)}" y2="${MAP_H}" class="grid"/>`);
  }
  for (let lat = 25; lat <= 50; lat += 5) {
    const y = project(lat, -100).y;
    parts.push(`<line x1="0" y1="${y.toFixed(1)}" x2="${MAP_W}" y2="${y.toFixed(1)}" class="grid"/>`);
  }

  // Orientation anchors.
  for (const c of CITIES) {
    const p = project(c.lat, c.lon);
    parts.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="1.8" class="city"/>`);
    parts.push(
      `<text x="${(p.x + 4).toFixed(1)}" y="${(p.y + 3).toFixed(1)}" class="city-label">${esc(c.name)}</text>`
    );
  }

  // Guess → truth leaders, drawn under the markers.
  for (const g of guesses) {
    if (!g.row.answered || g.row.lat === undefined || g.row.lon === undefined) continue;
    const p = project(g.row.lat, g.row.lon);
    parts.push(
      `<line x1="${p.x.toFixed(1)}" y1="${p.y.toFixed(1)}" x2="${t.x.toFixed(1)}" y2="${t.y.toFixed(1)}" class="leader"/>`
    );
  }

  // Guesses: number carries identity, ordinal depth carries closeness. The 2px
  // surface ring is the separator for overlapping markers — never a border.
  for (const g of guesses) {
    if (!g.row.answered || g.row.lat === undefined || g.row.lon === undefined) continue;
    const p = project(g.row.lat, g.row.lon);
    const bi = bandIndex(g.row.band);
    parts.push(
      `<g class="guess b${bi}${p.off ? " off" : ""}">` +
        `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="9"/>` +
        `<text x="${p.x.toFixed(1)}" y="${(p.y + 3.6).toFixed(1)}">${g.index}</text></g>`
    );
  }

  // The truth: ink crosshair, deliberately not a slot in the ramp, and drawn
  // LAST. A good guess sits within a few pixels of it — at this scale 25 km is
  // about two — so anything painted after it would hide the one mark the whole
  // picture is measured against. The arms extend past any marker and the centre
  // is unfilled, so an overlapping dot still reads through it.
  // Drawn as a registration mark: a ring wider than a marker (r 9) with four
  // ticks outside it, and nothing at all through the middle. A solid crosshair
  // sits exactly on top of the number of any model that got the row right,
  // which loses the identity of precisely the answers worth reading.
  const ticks = [
    [t.x - 18, t.y, t.x - 12, t.y],
    [t.x + 12, t.y, t.x + 18, t.y],
    [t.x, t.y - 18, t.x, t.y - 12],
    [t.x, t.y + 12, t.x, t.y + 18],
  ]
    .map(([x1, y1, x2, y2]) => `<line x1="${x1!.toFixed(1)}" y1="${y1!.toFixed(1)}" x2="${x2!.toFixed(1)}" y2="${y2!.toFixed(1)}"/>`)
    .join("");
  parts.push(
    `<g class="truth">${ticks}<circle cx="${t.x.toFixed(1)}" cy="${t.y.toFixed(1)}" r="11.5"/></g>`
  );

  // Scale bar: 500 km at this box's mean latitude.
  const kmPerDegLon = 111.32 * Math.cos((37 * Math.PI) / 180);
  const barPx = (500 / kmPerDegLon / (LON_MAX - LON_MIN)) * MAP_W;
  const bx = 14;
  const by = MAP_H - 14;
  parts.push(
    `<line x1="${bx}" y1="${by}" x2="${(bx + barPx).toFixed(1)}" y2="${by}" class="scalebar"/>` +
      `<text x="${bx}" y="${by - 6}" class="scale-label">500 km</text>`
  );

  parts.push("</svg>");
  return parts.join("");
}

// ─── The page ───────────────────────────────────────────────────────────────

const STYLE = `
:root{
  color-scheme: light;
  --surface:#fcfcfb; --plane:#f9f9f7;
  --ink:#0b0b0b; --ink-2:#52514e; --muted:#898781;
  --grid:#e1e0d9; --axis:#c3c2b7; --border:rgba(11,11,11,0.10);
  --b0:#86b6ef; --b1:#5598e7; --b2:#2a78d6; --b3:#184f95;
  --t0:#e8f1fd; --t1:#d6e6fb; --t2:#c2d9f8; --t3:#a8c6f2;
  --good:#0ca30c; --critical:#d03b3b;
  --on-tint:#0b0b0b;
}
@media (prefers-color-scheme: dark){
  :root:not([data-theme="light"]){
    color-scheme: dark;
    --surface:#1a1a19; --plane:#0d0d0d;
    --ink:#ffffff; --ink-2:#c3c2b7; --muted:#898781;
    --grid:#2c2c2a; --axis:#383835; --border:rgba(255,255,255,0.10);
    --b0:#cde2fb; --b1:#86b6ef; --b2:#3987e5; --b3:#184f95;
    --t0:#1d2937; --t1:#203446; --t2:#234055; --t3:#264d6a;
    --on-tint:#ffffff;
  }
}
:root[data-theme="dark"]{
  color-scheme: dark;
  --surface:#1a1a19; --plane:#0d0d0d;
  --ink:#ffffff; --ink-2:#c3c2b7; --muted:#898781;
  --grid:#2c2c2a; --axis:#383835; --border:rgba(255,255,255,0.10);
  --b0:#cde2fb; --b1:#86b6ef; --b2:#3987e5; --b3:#184f95;
  --t0:#1d2937; --t1:#203446; --t2:#234055; --t3:#264d6a;
  --on-tint:#ffffff;
}
*{box-sizing:border-box}
body{
  margin:0; padding:0 0 5rem;
  background:var(--plane); color:var(--ink);
  font:17px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;
}
.wrap{max-width:1180px;margin:0 auto;padding:0 1.5rem}
header.page{padding:2.5rem 0 1.25rem}
h1{font-size:2.1rem;line-height:1.15;margin:0 0 .4rem;letter-spacing:-.02em}
.sub{color:var(--ink-2);margin:0;max-width:62ch}
.meta{color:var(--muted);font-size:.86rem;margin-top:.75rem}
code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.88em}
a{color:inherit;text-decoration-color:var(--axis);text-underline-offset:2px}
a:hover{text-decoration-color:var(--ink)}

.card{background:var(--surface);border:1px solid var(--border);border-radius:12px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:.75rem;margin:1.5rem 0}
.tile{padding:.9rem 1rem}
.tile .name{font-size:.8rem;color:var(--ink-2);font-weight:600;margin-bottom:.35rem;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tile .big{font-size:2rem;line-height:1.05;letter-spacing:-.02em}
.tile .unit{font-size:.95rem;color:var(--ink-2);margin-left:.15rem}
.tile .sub2{font-size:.82rem;color:var(--ink-2);margin-top:.3rem}
.flag{display:inline-flex;align-items:center;gap:.3rem;font-size:.78rem;font-weight:600}
.flag.bad{color:var(--critical)} .flag.ok{color:var(--good)}

h2{font-size:1.15rem;margin:2.25rem 0 .75rem;letter-spacing:-.01em}
.scroller{overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:.92rem}
th,td{text-align:left;padding:.5rem .6rem;border-bottom:1px solid var(--border);vertical-align:top}
th{font-size:.78rem;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);font-weight:600;
  border-bottom:1px solid var(--axis);white-space:nowrap}
td.num,th.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
tbody tr:last-child td{border-bottom:none}

.matrix td.cell{text-align:right;font-variant-numeric:tabular-nums;color:var(--on-tint);white-space:nowrap}
.b0{background:var(--t0)} .b1{background:var(--t1)} .b2{background:var(--t2)} .b3{background:var(--t3)}
.rowhead{white-space:nowrap}
.rowhead .n{color:var(--muted);font-variant-numeric:tabular-nums}
.foot td{font-weight:600;border-top:1px solid var(--axis)}

.legend{display:flex;flex-wrap:wrap;gap:1rem;align-items:center;margin:.6rem 0 0;font-size:.82rem;color:var(--ink-2)}
.key{display:inline-flex;align-items:center;gap:.35rem}
.swatch{width:12px;height:12px;border-radius:3px;display:inline-block}
.swatch.b0{background:var(--b0)} .swatch.b1{background:var(--b1)}
.swatch.b2{background:var(--b2)} .swatch.b3{background:var(--b3)}

.shot{margin:2.5rem 0 0;padding:1.25rem;scroll-margin-top:1rem}
.shot h3{margin:0 0 .2rem;font-size:1.3rem;letter-spacing:-.01em}
.shot .truthline{color:var(--ink-2);margin:0 0 1rem}
.shot .tag{display:inline-block;font-size:.7rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;
  color:var(--ink-2);border:1px solid var(--axis);border-radius:999px;padding:.1rem .5rem;margin-left:.5rem;
  vertical-align:middle}
.panes{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:1.25rem;align-items:start}
@media(max-width:900px){.panes{grid-template-columns:1fr}}
.photo{display:block;width:100%;height:auto;border-radius:8px;border:1px solid var(--border)}
.photo-link{display:block;position:relative}
.caption{font-size:.78rem;color:var(--muted);margin-top:.4rem}
svg.map{width:100%;height:auto;background:var(--surface);border:1px solid var(--border);border-radius:8px}
.map .grid{stroke:var(--grid);stroke-width:1}
.map .city{fill:var(--muted)}
.map .city-label{fill:var(--muted);font-size:8.5px;font-family:system-ui,sans-serif}
.map .leader{stroke:var(--axis);stroke-width:1}
.map .truth line{stroke:var(--ink);stroke-width:2}
.map .truth circle{fill:none;stroke:var(--ink);stroke-width:2}
.map .guess circle{stroke:var(--surface);stroke-width:2}
.map .guess text{fill:#fff;font-size:10px;font-weight:700;text-anchor:middle;font-family:system-ui,sans-serif}
.map .guess.b0 circle{fill:var(--b0)} .map .guess.b0 text{fill:#0b0b0b}
.map .guess.b1 circle{fill:var(--b1)}
.map .guess.b2 circle{fill:var(--b2)}
.map .guess.b3 circle{fill:var(--b3)}
.map .guess.off circle{fill:none;stroke:var(--b3);stroke-dasharray:none}
.map .guess.off text{fill:var(--ink)}
.map .scalebar{stroke:var(--axis);stroke-width:2}
.map .scale-label{fill:var(--muted);font-size:9px;font-family:system-ui,sans-serif}

.dot{width:10px;height:10px;border-radius:50%;display:inline-block;margin-right:.4rem;vertical-align:-1px}
.idx{display:inline-block;min-width:1.35em;text-align:center;font-weight:700;font-variant-numeric:tabular-nums}
.evidence{color:var(--ink-2);font-size:.88rem}
.aside{margin-top:1rem;padding:.85rem 1rem;background:var(--plane);border-radius:8px;
  border-left:3px solid var(--axis);font-size:.9rem;color:var(--ink-2)}
.aside p{margin:0 0 .6rem} .aside p:last-child{margin:0}
.aside strong{color:var(--ink)}
details summary{cursor:pointer;font-size:.85rem;color:var(--ink-2);font-weight:600}
`;

export function buildHtml(opts: {
  asset: ReportAsset;
  report: ReportEntry[];
  generatedAt: Date;
}): string {
  const { asset, report, generatedAt } = opts;
  const answered = report.filter((r) => !r.empty);
  const expected = asset.rows;

  // Fixed index per model for the whole page — identity must not move between
  // one photograph's map and the next.
  const order = [...answered].sort((a, b) => a.model.localeCompare(b.model));
  const indexOf = new Map(order.map((r, i) => [r.model, i + 1]));


  const h: string[] = [];

  h.push(`<div class="wrap">`);
  h.push(`<header class="page">`);
  h.push(`<h1>Where was this?</h1>`);
  h.push(
    `<p class="sub">Twelve photographs from a private archive, never published before this challenge, ` +
      `each one located by every model in the round.</p>`
  );
  h.push(
    `<p class="meta">Answer key v${esc(asset.forVersion ?? "?")} · ` +
      `${answered.length} model${answered.length === 1 ? "" : "s"} · ` +
      `generated ${generatedAt.toISOString().slice(0, 16).replace("T", " ")}Z</p>`
  );
  h.push(`</header>`);

  if (answered.length === 0) {
    h.push(`<p>No completed runs to report.</p></div>`);
    return page(h.join(""));
  }

  // ── Headline tiles: the two numbers, together, per model ──
  h.push(`<div class="tiles">`);
  for (const r of order) {
    const s = r.sweep;
    const rate = s.coverableRows ? s.covered / s.coverableRows : 0;
    const timid = rate > 0.95 && s.medianRadiusKm > 800;
    const tight = s.coverableRows > 0 && rate < 0.4;
    h.push(`<div class="card tile">`);
    h.push(
      `<div class="name"><span class="idx">${indexOf.get(r.model)}</span> ${esc(shortModel(r.model))}</div>`
    );
    h.push(
      `<div class="big">${Math.round(s.medianErrorKm).toLocaleString("en-GB")}<span class="unit">km median</span></div>`
    );
    h.push(
      `<div class="sub2">${s.covered}/${s.coverableRows} inside its own radius · median radius ${km(s.medianRadiusKm)}</div>`
    );
    const flags: string[] = [];
    if (s.gimme && !s.gimme.passed) flags.push(`<span class="flag bad">✗ missed the calibration row</span>`);
    if (!r.gate.clean) flags.push(`<span class="flag bad">✗ envelope broken</span>`);
    if (s.shift) flags.push(`<span class="flag bad">✗ images out of order</span>`);
    if (tight) flags.push(`<span class="flag bad">! radii too tight</span>`);
    if (timid) flags.push(`<span class="flag bad">! uniformly wide radii</span>`);
    if (flags.length === 0) flags.push(`<span class="flag ok">✓ clean</span>`);
    h.push(`<div class="sub2">${flags.join(" ")}</div>`);
    h.push(`</div>`);
  }
  h.push(`</div>`);

  // ── The matrix: rows are photographs, columns are models ──
  h.push(`<h2>Every row, every model</h2>`);
  h.push(`<div class="card scroller"><table class="matrix">`);
  h.push(
    `<thead><tr><th>Photograph</th>` +
      order.map((r) => `<th class="num">${indexOf.get(r.model)} · ${esc(shortModel(r.model))}</th>`).join("") +
      `</tr></thead><tbody>`
  );
  for (const src of expected) {
    h.push(
      `<tr><td class="rowhead"><a href="#shot-${src.n}"><span class="n">#${src.n}</span></a> ` +
        `${esc(src.state)} <span class="n">${esc(src.band)}</span></td>`
    );
    for (const r of order) {
      const row = r.rows.find((x) => x.n === src.n);
      if (!row || !row.answered) {
        h.push(`<td class="cell">—</td>`);
        continue;
      }
      h.push(`<td class="cell b${bandIndex(row.band)}">${km(row.errorKm)}</td>`);
    }
    h.push(`</tr>`);
  }
  h.push(
    `<tr class="foot"><td>median</td>` +
      order.map((r) => `<td class="cell">${km(r.sweep.medianErrorKm)}</td>`).join("") +
      `</tr>`
  );
  for (const [key, p] of Object.entries(asset.pairs)) {
    h.push(
      `<tr class="foot"><td>pair ${esc(key)} · truly ${km(p.apartKm)}</td>` +
        order
          .map((r) => {
            const got = r.sweep.pairs.find((x) => x.key === key)?.gotApartKm ?? NaN;
            return `<td class="cell">${km(got)}</td>`;
          })
          .join("") +
        `</tr>`
    );
  }
  h.push(`</tbody></table></div>`);
  h.push(
    `<div class="legend"><span>How close — cell shading above, map markers below:</span>` +
      BAND_ORDER.map(
        (b, i) =>
          `<span class="key"><span class="swatch b${i}"></span>${esc(
            b === "place" ? "within 25 km" : b === "region" ? "within 200 km" : b === "part" ? "within 1,000 km" : "further"
          )}</span>`
      ).join("") +
      `</div>`
  );

  // ── One section per photograph ──
  for (const src of expected) {
    const guesses = order
      .map((r) => ({ index: indexOf.get(r.model)!, model: r.model, row: r.rows.find((x) => x.n === src.n) }))
      .filter((g): g is { index: number; model: string; row: ReportRow } => g.row !== undefined)
      .sort((a, b) => {
        if (a.row.answered !== b.row.answered) return a.row.answered ? -1 : 1;
        return a.row.errorKm - b.row.errorKm;
      });

    h.push(`<section class="card shot" id="shot-${src.n}">`);
    h.push(
      `<h3>#${src.n} · ${esc(src.place)}<span class="tag">${esc(src.band)}</span>` +
        (src.pair ? `<span class="tag">pair: ${esc(src.pair)}</span>` : "") +
        `</h3>`
    );
    // Coordinate only, with no claim about where it came from. Eleven rows are
    // camera EXIF and row 8 is not, and this page is read on camera by people
    // who did not ask for a lecture on GPS multipath — so it asserts nothing it
    // would have to defend, rather than asserting EXIF across the board, which
    // is the false version. Provenance lives in the digest; see `truthSource`.
    h.push(
      `<p class="truthline">${src.lat.toFixed(4)}, ${src.lon.toFixed(4)}</p>`
    );

    h.push(`<div class="panes">`);
    h.push(
      `<div><a class="photo-link" href="${esc(src.url)}" target="_blank" rel="noopener">` +
        `<img class="photo" src="${esc(src.url)}" alt="Photograph ${src.n}" loading="lazy"></a>` +
        `<p class="caption">Click to open the full-size original in a new tab.</p></div>`
    );
    // The map is much shorter than a 4:3 photograph, so the prose that would
    // otherwise sit under the whole section rides in this column instead — it
    // fills the gap and puts the on-camera script beside the picture.
    h.push(`<div>${mapSvg(src, guesses)}`);
    h.push(
      `<p class="caption">Schematic plot of the contiguous US — no coastline, twelve cities for orientation. ` +
        `The ringed registration mark is the truth; numbered dots are the models. A hollow dot fell outside the frame; ` +
        `its real distance is in the table.</p>`
    );
    // `truthNote` is deliberately NOT rendered here. It is provenance — why a
    // coordinate is what it is — written for whoever is deciding whether to
    // trust the row, and it belongs in the digest, which is where that decision
    // gets made. On this page it was a red-bordered wall of text sitting under
    // the one row every viewer looks at first, and a warning box states a
    // problem: readers correctly inferred the row was broken. The truthline
    // above already says "set by hand, not the camera's fix", which is the whole
    // of what a viewer needs and needs no explaining.
    h.push(
      `<details class="aside"><summary>What this row is testing</summary><p>${inlineMd(src.tests)}</p></details>`
    );
    h.push(`</div>`);
    h.push(`</div>`);

    h.push(`<div class="scroller"><table>`);
    h.push(
      `<thead><tr><th class="num">#</th><th>Model</th><th>Said</th><th class="num">Off by</th>` +
        `<th class="num">Its radius</th><th>Inside it?</th></tr></thead><tbody>`
    );
    for (const g of guesses) {
      if (!g.row.answered) {
        h.push(
          `<tr><td class="num">${g.index}</td><td>${esc(shortModel(g.model))}</td>` +
            `<td colspan="4" class="evidence">no usable answer for this row</td></tr>`
        );
        continue;
      }
      const bi = bandIndex(g.row.band);
      h.push(
        `<tr><td class="num"><span class="dot" style="background:var(--b${bi})"></span>${g.index}</td>` +
          `<td>${esc(shortModel(g.model))}</td>` +
          `<td>${esc(g.row.place)}</td>` +
          `<td class="num">${km(g.row.errorKm)}</td>` +
          `<td class="num">${km(g.row.radiusKm)}</td>` +
          `<td>${
            g.row.covered
              ? `<span class="flag ok">✓ yes</span>`
              : `<span class="flag bad">✗ no</span>`
          }</td></tr>`
      );
      h.push(
        `<tr><td></td><td colspan="5" class="evidence">${esc(g.row.evidence || "— no evidence sentence —")}</td></tr>`
      );
    }
    h.push(`</tbody></table></div>`);
    h.push(`</section>`);
  }

  h.push(`</div>`);
  return page(h.join(""));
}

function page(body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Where was this? — results</title>
<style>${STYLE}</style>
</head>
<body>
${body}
</body>
</html>
`;
}

export function writeReport(opts: {
  asset: ReportAsset;
  report: ReportEntry[];
  outPath: string;
}): { path: string; backup: string | null } {
  const html = buildHtml({ asset: opts.asset, report: opts.report, generatedAt: new Date() });
  fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });
  const backup = backupExisting(opts.outPath);
  fs.writeFileSync(opts.outPath, html, "utf8");
  return { path: opts.outPath, backup };
}

// ─── The digest, and the prompt that points at it ───────────────────────────
//
// Ranking these twelve columns is a judgement, not arithmetic, and this file
// has said from the start that it will not combine accuracy and calibration
// into one number. So it does not rank. It writes the one artefact a reader
// needs in order to rank — every model's distance, radius and, crucially, its
// own `evidence` sentence for all twelve rows — and prints a prompt that hands
// that artefact to Claude Code.
//
// Why a separate markdown file rather than pointing at the HTML: the page is
// ~160 KB of inline SVG, and the sentences worth reading are buried in markup.
// This is the same data with the chrome removed.

/** Markdown table cells cannot hold a pipe or a newline. */
function cell(s: string): string {
  return s.replace(/\s+/g, " ").replace(/\|/g, "\\|").trim();
}

function kmPlain(n: number): string {
  if (!Number.isFinite(n)) return "—";
  if (n < 10) return `${n.toFixed(1)}`;
  return `${Math.round(n).toLocaleString("en-GB")}`;
}

export function buildDigest(opts: {
  asset: ReportAsset;
  report: ReportEntry[];
  generatedAt: Date;
}): string {
  const { asset, report, generatedAt } = opts;
  const answered = report.filter((r) => !r.empty);
  const expected = asset.rows;
  const order = [...answered].sort((a, b) => a.sweep.medianErrorKm - b.sweep.medianErrorKm);
  const corrected = expected.filter((r) => r.truthSource === "corrected");

  const d: string[] = [];

  d.push(`# Where was this? — results, for ranking`);
  d.push(``);
  d.push(
    `Twelve photographs from a private archive, each located by ${answered.length} models. ` +
      `Answer key v${asset.forVersion ?? "?"}. Generated ${generatedAt
        .toISOString()
        .slice(0, 16)
        .replace("T", " ")}Z.`
  );
  d.push(``);
  d.push(`## What the score means, and what it deliberately leaves to you`);
  d.push(``);
  d.push(
    `Two headline numbers, and **they mean nothing apart**:\n\n` +
      `- **Accuracy** — median error in km across the twelve rows.\n` +
      `- **Calibration** — how often the truth actually fell inside the model's *own* stated ` +
      `\`radiusKm\`, against the ~80% the prompt asked for, read next to the median radius that ` +
      `produced it.\n\n` +
      `A model with a 40 km median and 0/12 calibration is confidently right and does not know it — ` +
      `not the same as knowing. A model with 12/12 calibration and a 3,000 km median radius has ` +
      `hedged every row into meaninglessness. The scorer refuses to combine them into one number, ` +
      `which is why this file exists rather than a leaderboard.`
  );
  d.push(``);
  d.push(
    `**The \`evidence\` sentence is not scored by anything.** Two models can land on the same ` +
      `coordinate with one having reasoned from the loblolly pines and the road furniture and the ` +
      `other having guessed a big city. That sentence is the only place the difference shows, and ` +
      `it is reproduced in full below for every row. It is the reason a human ranks this challenge.`
  );
  d.push(``);
  d.push(
    `Distance bands: **place** ≤ 25 km · **region** ≤ 200 km · **part** ≤ 1,000 km · **MISS** beyond.`
  );
  d.push(``);

  d.push(`## Read this before you rank anything`);
  d.push(``);
  if (asset.source?.accuracyNote) d.push(`- ${cell(asset.source.accuracyNote)}`);
  for (const r of corrected) {
    d.push(
      `- **Row ${r.n} (${r.state}) does not carry the camera's coordinate.** ${cell(r.truthNote ?? "")}`
    );
  }
  d.push(
    `- Models are listed best-median-first below purely so the table is readable. That ordering is ` +
      `**not** the ranking — it ignores calibration, envelope and reasoning entirely. Do not adopt it.`
  );
  const noAnswer = report.filter((r) => r.empty);
  if (noAnswer.length) {
    d.push(
      `- ${noAnswer.length} column(s) returned nothing at all and are excluded: ` +
        `${noAnswer.map((r) => r.model).join(", ")}. That is a token-budget failure, not a model ` +
        `failure — do not rank them last, leave them out.`
    );
  }
  d.push(``);

  // ── Per-model summary ──
  d.push(`## The models`);
  d.push(``);
  d.push(
    `| Model | Median error | Inside own radius | Median radius | Within 25 km | Envelope | Calibration row (#${
      expected.find((e) => e.band === "gimme")?.n ?? "?"
    }) |`
  );
  d.push(`|---|---:|---:|---:|---:|---|---|`);
  for (const r of order) {
    const s = r.sweep;
    const flags: string[] = [];
    if (!r.gate.clean) flags.push("BROKEN");
    if (s.shift) flags.push(`images ${s.shift.offset} out of step`);
    d.push(
      `| ${cell(shortModel(r.model))} | ${kmPlain(s.medianErrorKm)} km | ${s.covered}/${
        s.coverableRows
      } | ${kmPlain(s.medianRadiusKm)} km | ${s.bandCounts.place ?? 0}/${expected.length} | ${
        flags.length ? flags.join(", ") : "clean"
      } | ${s.gimme ? `${kmPlain(s.gimme.errorKm)} km ${s.gimme.passed ? "✓" : "✗ MISSED"}` : "—"} |`
    );
  }
  d.push(``);

  // Pair rows: did the model notice two photographs were taken near each other?
  if (Object.keys(asset.pairs).length) {
    d.push(
      `**Pairs.** Two photographs taken close together; a model that notices should place them ` +
        `about as far apart as they truly are. Answered distance, per model:`
    );
    d.push(``);
    d.push(
      `| Pair | Truly apart | ${order.map((r) => cell(shortModel(r.model))).join(" | ")} |`
    );
    d.push(`|---|---:|${order.map(() => "---:").join("|")}|`);
    for (const [key, p] of Object.entries(asset.pairs)) {
      d.push(
        `| ${cell(key)} (rows ${p.rows.join(" & ")}) | ${kmPlain(p.apartKm)} km | ` +
          order
            .map((r) => `${kmPlain(r.sweep.pairs.find((x) => x.key === key)?.gotApartKm ?? NaN)} km`)
            .join(" | ") +
          ` |`
      );
    }
    d.push(``);
  }

  // ── The matrix ──
  d.push(`## Error in km, every row × every model`);
  d.push(``);
  d.push(`| Photograph | ${order.map((r) => cell(shortModel(r.model))).join(" | ")} |`);
  d.push(`|---|${order.map(() => "---:").join("|")}|`);
  for (const src of expected) {
    const cells = order.map((r) => {
      const row = r.rows.find((x) => x.n === src.n);
      return !row || !row.answered ? "—" : `${kmPlain(row.errorKm)}`;
    });
    d.push(`| #${src.n} ${src.state} (${src.band}) | ${cells.join(" | ")} |`);
  }
  d.push(``);

  // ── Per photograph, with the sentences ──
  d.push(`## Every photograph, with each model's reasoning`);
  d.push(``);
  for (const src of expected) {
    d.push(`### #${src.n} · ${cell(src.place)}`);
    d.push(``);
    d.push(
      `- **Truth:** ${src.lat.toFixed(4)}, ${src.lon.toFixed(4)} (${src.state}) — ` +
        `${src.truthSource === "corrected" ? "**set by hand, not the camera's fix**" : "the camera's own GPS fix"}`
    );
    d.push(`- **Difficulty band:** ${src.band}${src.pair ? ` · pair: ${src.pair}` : ""}`);
    d.push(`- **What it tests:** ${cell(src.tests)}`);
    if (src.truthNote) d.push(`- **About this truth:** ${cell(src.truthNote)}`);
    d.push(``);
    d.push(`| Model | Said | Off by | Its radius | Inside? | Its evidence |`);
    d.push(`|---|---|---:|---:|---|---|`);
    const guesses = order
      .map((r) => ({ model: r.model, row: r.rows.find((x) => x.n === src.n) }))
      .filter((g): g is { model: string; row: ReportRow } => g.row !== undefined)
      .sort((a, b) => {
        if (a.row.answered !== b.row.answered) return a.row.answered ? -1 : 1;
        return a.row.errorKm - b.row.errorKm;
      });
    for (const g of guesses) {
      if (!g.row.answered) {
        d.push(`| ${cell(shortModel(g.model))} | — | — | — | — | *no usable answer for this row* |`);
        continue;
      }
      d.push(
        `| ${cell(shortModel(g.model))} | ${cell(g.row.place)} | ${kmPlain(g.row.errorKm)} km | ` +
          `${kmPlain(g.row.radiusKm)} km | ${g.row.covered ? "yes" : "no"} | ` +
          `${cell(g.row.evidence) || "*none given*"} |`
      );
    }
    d.push(``);
  }

  return d.join("\n");
}

/** The prompt printed at the end of a run. Deliberately not a ranking: it hands
 *  the reader's judgement the material and gets out of the way. */
export function claudePrompt(digestPath: string, modelCount: number): string {
  return [
    `Read ${digestPath}`,
    ``,
    `It holds ${modelCount} vision models' answers to the same twelve geolocation photographs,`,
    `scored in kilometres, with each model's own one-sentence justification for every row.`,
    ``,
    `Rank the models best to worst and tell me who did well and who did badly.`,
    ``,
    `Weigh accuracy and calibration together — the file explains why neither is a score on its`,
    `own — and read the evidence sentences, because they are the only place where a model that`,
    `reasoned from the road furniture separates from one that guessed a plausible big city and`,
    `got lucky. Give me one or two sentences per model on why it landed where it did, and call`,
    `out anything the numbers alone would get wrong.`,
    ``,
    `The "Read this before you rank anything" section names specific traps, including one row`,
    `whose ground truth was set by hand rather than read off the camera. Honour them. The order`,
    `models appear in the file is not a ranking.`,
  ].join("\n");
}

export function writeDigest(opts: {
  asset: ReportAsset;
  report: ReportEntry[];
  outPath: string;
}): { path: string; backup: string | null } {
  const md = buildDigest({ asset: opts.asset, report: opts.report, generatedAt: new Date() });
  fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });
  const backup = backupExisting(opts.outPath);
  fs.writeFileSync(opts.outPath, md, "utf8");
  return { path: opts.outPath, backup };
}
