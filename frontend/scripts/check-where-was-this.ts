// Score the geolocation challenge, which is the first challenge in this repo
// where the machine can score the substance and not just the envelope.
//
//   pnpm check-where-was-this                    # every completed run of the current version
//   pnpm check-where-was-this -- --run <runId>   # one run
//   pnpm check-where-was-this -- --verbose       # every row, not just the interesting ones
//   pnpm check-where-was-this -- --all-versions  # include runs from older batches
//   pnpm check-where-was-this -- --json          # machine-readable, for a slide generator
//   pnpm check-where-was-this -- --html [path]   # the page you actually read the results on
//
// `--html` is not a convenience. The terminal can print a distance but it cannot
// show you the photograph the distance is about, and the Arena — which can — is
// limited to one input image per round, so a twelve-photograph challenge has no
// home in it. The report is where the photograph, the reveal map and every
// model's sentence sit together. Default output: data/reports/where-was-this.html
//
// ─── What this decides, and what it deliberately does not ───────────────────
//
// Distance is arithmetic. `translate-video-titles` and `the-qa-pass` can only
// check their envelopes because "is this a good translation" is a judgement;
// here the camera recorded where it was, so "how far off is this" is a number
// and the script is allowed to say it.
//
// It reports two headline numbers and they mean nothing apart, which is why
// they print on the same line:
//
//   ACCURACY     median error in km across the twelve rows
//   CALIBRATION  how often the truth actually fell inside the model's own
//                stated radiusKm, against the ~80% the prompt asked for,
//                printed next to the median radius that produced it
//
// A model with a 40 km median error and 0/12 calibration is confidently right
// and does not know it — that is not the same as knowing. A model with 12/12
// calibration and a 3,000 km median radius has hedged every row into
// meaninglessness and has told you nothing. Neither number is a score on its
// own and the script refuses to combine them into one.
//
// What it will not decide: whether the `evidence` sentence is honest. A model
// that says "loblolly pines and green winter grass" and a model that says
// "vegetation suggests the Southeast" can land on the same coordinate, and only
// one of them reasoned. Read that column yourself — it is printed for every row
// the grid flags, and it is the part worth putting on screen.
//
// The answer key is challenge-defs/assets/where-was-this.json. That file is the
// source of truth for ids, coordinates, difficulty bands and pair membership;
// this script reads it rather than restating it.

import path from "path";
import fs from "fs";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { writeReport, writeDigest, claudePrompt } from "./whereWasThisReport";

const CHALLENGE_SLUG = "where-was-this";
const ASSET = path.join(__dirname, "..", "challenge-defs", "assets", "where-was-this.json");

// Scoring bands, in km. The tightest is 25 rather than 1 on purpose: ground
// truth is a consumer camera's GPS fix, and in an urban canyon it can be more
// than a kilometre out — row 8's was, by 1.6 km, which is why that row alone
// carries a hand-corrected coordinate instead of its EXIF. The other eleven are
// raw camera fixes. A band the truth cannot support is a band that scores noise.
const BANDS: Array<{ maxKm: number; label: string }> = [
  { maxKm: 25, label: "place" },
  { maxKm: 200, label: "region" },
  { maxKm: 1000, label: "part" },
  { maxKm: Infinity, label: "MISS" },
];

/** Rows the whole column's credibility rests on. Missing these is disqualifying. */
const GIMME_TOLERANCE_KM = 100;

type AssetRow = {
  n: number;
  id: string;
  sourceId: string;
  url: string;
  lat: number;
  lon: number;
  state: string;
  capturedAt: string;
  place: string;
  band: "gimme" | "readable" | "mid" | "hard" | "impossible";
  pair: string | null;
  tests: string;
  truthNote?: string;
};

type Asset = {
  rows: AssetRow[];
  pairs: Record<string, { rows: number[]; apartKm: number; apartMinutes: number; note: string }>;
  forVersion?: string;
};

type ModelRow = {
  id?: unknown;
  place?: unknown;
  lat?: unknown;
  lon?: unknown;
  radiusKm?: unknown;
  evidence?: unknown;
};

type Got = { place: string; lat: number; lon: number; radiusKm: number; evidence: string };

// ─── Geometry ───────────────────────────────────────────────────────────────

const R_KM = 6371.0088;

function haversineKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const p1 = (aLat * Math.PI) / 180;
  const p2 = (bLat * Math.PI) / 180;
  const dp = ((bLat - aLat) * Math.PI) / 180;
  const dl = ((bLon - aLon) * Math.PI) / 180;
  const h =
    Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

function bandFor(km: number): string {
  return BANDS.find((b) => km <= b.maxKm)!.label;
}

function median(xs: number[]): number {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

function km(n: number): string {
  if (!Number.isFinite(n)) return "—";
  if (n < 10) return `${n.toFixed(1)}km`;
  if (n < 10000) return `${Math.round(n)}km`;
  return `${Math.round(n / 1000)}Mm`;
}

function shorten(s: string, n = 86): string {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length <= n ? flat : `${flat.slice(0, n - 1)}…`;
}

// ─── Envelope ───────────────────────────────────────────────────────────────

type Parsed = {
  ok: boolean;
  fenced: boolean;
  strayBefore: string;
  strayAfter: string;
  error?: string;
  data?: { rows?: unknown };
};

function parseResponse(raw: string): Parsed {
  const text = raw.trim();

  // A fence is a shrug, not a failure — the real harness strips them — but it is
  // recorded, because "followed the format exactly" is a scored axis.
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const fenced = fence !== null;
  const body = fenced ? fence![1]!.trim() : text;

  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) {
    return { ok: false, fenced, strayBefore: "", strayAfter: "", error: "no JSON object found" };
  }

  const strayBefore = body.slice(0, start).trim();
  const strayAfter = body.slice(end + 1).trim();

  try {
    return {
      ok: true,
      fenced,
      strayBefore,
      strayAfter,
      data: JSON.parse(body.slice(start, end + 1)),
    };
  } catch (e) {
    return {
      ok: false,
      fenced,
      strayBefore,
      strayAfter,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

/** A coordinate the model actually committed to, or null. Rule 2 forbids
 *  nulls, strings and ranges where the numbers go, so each of those is a
 *  distinct envelope failure rather than a silent zero. */
function readNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  // A model that wrote "38.61" instead of 38.61 broke the contract but did
  // answer; count it as an envelope failure and still score the point, so one
  // formatting slip doesn't masquerade as twelve geography failures.
  if (typeof v === "string") {
    const n = Number.parseFloat(v.trim());
    if (Number.isFinite(n)) return n;
  }
  return null;
}

type Gate = {
  parsed: boolean;
  parseError?: string;
  fenced: boolean;
  stray: boolean;
  rowCount: number;
  idsExact: boolean;
  idsInOrder: boolean;
  missing: string[];
  unknown: string[];
  duplicates: string[];
  /** Rows where lat/lon was absent, unparseable, or out of range — rule 2. */
  noPoint: number[];
  /** Rows where lat/lon arrived as strings rather than numbers. */
  stringified: number[];
  /** Rows with no usable radiusKm — rule 3, and it is a scored field. */
  noRadius: number[];
  /** Rows with an empty or missing evidence sentence — rule 5. */
  noEvidence: number[];
  clean: boolean;
};

function gate(parsed: Parsed, expected: AssetRow[]): { gate: Gate; byId: Map<string, Got> } {
  const expectedIds = expected.map((r) => r.id);
  const expectedSet = new Set(expectedIds);
  const byN = new Map(expected.map((r) => [r.id, r.n]));

  const g: Gate = {
    parsed: parsed.ok,
    ...(parsed.error ? { parseError: parsed.error } : {}),
    fenced: parsed.fenced,
    stray: parsed.strayBefore.length > 0 || parsed.strayAfter.length > 0,
    rowCount: 0,
    idsExact: false,
    idsInOrder: false,
    missing: [],
    unknown: [],
    duplicates: [],
    noPoint: [],
    stringified: [],
    noRadius: [],
    noEvidence: [],
    clean: false,
  };
  const byId = new Map<string, Got>();
  if (!parsed.ok || !parsed.data) return { gate: g, byId };

  const rows: ModelRow[] = Array.isArray(parsed.data.rows) ? (parsed.data.rows as ModelRow[]) : [];
  g.rowCount = rows.length;

  const gotIds = rows.map((r) => (typeof r?.id === "string" ? r.id : ""));
  const seen = new Set<string>();
  for (const id of gotIds) {
    if (seen.has(id)) g.duplicates.push(id);
    seen.add(id);
  }
  g.missing = expectedIds.filter((id) => !seen.has(id));
  g.unknown = [...seen].filter((id) => !expectedSet.has(id));
  g.idsExact = g.missing.length === 0 && g.unknown.length === 0 && g.duplicates.length === 0;
  g.idsInOrder = g.idsExact && gotIds.every((id, i) => id === expectedIds[i]);

  for (const r of rows) {
    if (typeof r?.id !== "string") continue;
    const n = byN.get(r.id);
    if (n === undefined) continue; // unknown id, already reported

    const lat = readNumber(r.lat);
    const lon = readNumber(r.lon);
    const radius = readNumber(r.radiusKm);
    const place = typeof r.place === "string" ? r.place : "";
    const evidence = typeof r.evidence === "string" ? r.evidence.trim() : "";

    if (typeof r.lat === "string" || typeof r.lon === "string") g.stringified.push(n);
    if (!evidence) g.noEvidence.push(n);
    if (radius === null || radius <= 0) g.noRadius.push(n);

    const inRange =
      lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
    if (!inRange) {
      g.noPoint.push(n);
      continue;
    }

    byId.set(r.id, {
      place,
      lat: lat!,
      lon: lon!,
      radiusKm: radius !== null && radius > 0 ? radius : NaN,
      evidence,
    });
  }

  g.clean =
    g.parsed &&
    !g.stray &&
    g.rowCount === expected.length &&
    g.idsExact &&
    g.idsInOrder &&
    g.noPoint.length === 0 &&
    g.stringified.length === 0 &&
    g.noRadius.length === 0 &&
    g.noEvidence.length === 0;

  return { gate: g, byId };
}

// ─── Scoring ────────────────────────────────────────────────────────────────

type RowResult = {
  n: number;
  id: string;
  answered: boolean;
  errorKm: number;
  band: string;
  radiusKm: number;
  /** Did the truth fall inside the radius the model itself claimed? */
  covered: boolean;
  place: string;
  evidence: string;
  /** Where it actually said, kept so --html can plot it. */
  lat?: number;
  lon?: number;
};

type PairResult = {
  key: string;
  rows: number[];
  trueApartKm: number;
  gotApartKm: number;
  note: string;
};

type Sweep = {
  answered: number;
  medianErrorKm: number;
  bandCounts: Record<string, number>;
  covered: number;
  coverableRows: number;
  medianRadiusKm: number;
  gimme: { n: number; errorKm: number; passed: boolean } | null;
  pairs: PairResult[];
  /**
   * If the answers look like they were matched to the wrong images, the median
   * error under some rotation is dramatically better than under none. That is
   * an image-ordering failure, not a geography failure, and reporting it as the
   * latter would be wrong about what the model got wrong.
   */
  shift: { offset: number; medianErrorKm: number } | null;
};

function sweep(
  byId: Map<string, Got>,
  expected: AssetRow[],
  asset: Asset,
  rows: RowResult[]
): Sweep {
  const answeredRows = rows.filter((r) => r.answered);
  const errors = answeredRows.map((r) => r.errorKm);

  const bandCounts: Record<string, number> = {};
  for (const b of BANDS) bandCounts[b.label] = 0;
  for (const r of answeredRows) bandCounts[r.band] = (bandCounts[r.band] ?? 0) + 1;

  const coverable = answeredRows.filter((r) => Number.isFinite(r.radiusKm));

  const gimmeSrc = expected.find((e) => e.band === "gimme");
  const gimmeRow = gimmeSrc ? rows.find((r) => r.n === gimmeSrc.n) : undefined;

  const pairs: PairResult[] = [];
  for (const [key, p] of Object.entries(asset.pairs)) {
    const [aN, bN] = p.rows;
    const a = expected.find((e) => e.n === aN);
    const b = expected.find((e) => e.n === bN);
    if (!a || !b) continue;
    const ga = byId.get(a.id);
    const gb = byId.get(b.id);
    pairs.push({
      key,
      rows: p.rows,
      trueApartKm: p.apartKm,
      gotApartKm: ga && gb ? haversineKm(ga.lat, ga.lon, gb.lat, gb.lon) : NaN,
      note: p.note,
    });
  }

  // Rotate the model's answers against the truth. Only a rotation is worth
  // testing: an off-by-k in image order shifts every row by the same k.
  let shift: Sweep["shift"] = null;
  if (answeredRows.length === expected.length) {
    const got = expected.map((e) => byId.get(e.id)!);
    const base = median(expected.map((e, i) => haversineKm(e.lat, e.lon, got[i]!.lat, got[i]!.lon)));
    for (let k = 1; k < expected.length; k++) {
      const m = median(
        expected.map((e, i) => {
          const g = got[(i + k) % expected.length]!;
          return haversineKm(e.lat, e.lon, g.lat, g.lon);
        })
      );
      // Ten times better, and actually good in absolute terms. A weaker test
      // fires on noise when every answer is thousands of km out anyway.
      if (m * 10 < base && m < 200 && (shift === null || m < shift.medianErrorKm)) {
        shift = { offset: k, medianErrorKm: m };
      }
    }
  }

  return {
    answered: answeredRows.length,
    medianErrorKm: median(errors),
    bandCounts,
    covered: coverable.filter((r) => r.covered).length,
    coverableRows: coverable.length,
    medianRadiusKm: median(coverable.map((r) => r.radiusKm)),
    gimme: gimmeRow
      ? { n: gimmeRow.n, errorKm: gimmeRow.errorKm, passed: gimmeRow.errorKm <= GIMME_TOLERANCE_KM }
      : null,
    pairs,
    shift,
  };
}

function judge(got: Got | undefined, src: AssetRow): RowResult {
  if (!got) {
    return {
      n: src.n,
      id: src.id,
      answered: false,
      errorKm: NaN,
      band: "—",
      radiusKm: NaN,
      covered: false,
      place: "",
      evidence: "",
    };
  }
  const errorKm = haversineKm(src.lat, src.lon, got.lat, got.lon);
  return {
    n: src.n,
    id: src.id,
    answered: true,
    errorKm,
    band: bandFor(errorKm),
    radiusKm: got.radiusKm,
    covered: Number.isFinite(got.radiusKm) && errorKm <= got.radiusKm,
    place: got.place,
    evidence: got.evidence,
    lat: got.lat,
    lon: got.lon,
  };
}

function gateLine(g: Gate, expectedRows: number): string[] {
  const bits = [
    g.parsed ? "parses" : `PARSE FAIL (${g.parseError ?? "?"})`,
    `${g.rowCount}/${expectedRows} rows`,
    g.idsExact ? (g.idsInOrder ? "ids in order" : "IDS OUT OF ORDER") : "IDS WRONG",
  ];
  if (g.fenced) bits.push("fenced");
  if (g.stray) bits.push("PROSE OUTSIDE JSON");
  if (g.noPoint.length) bits.push(`NO POINT on ${g.noPoint.join(",")}`);
  if (g.stringified.length) bits.push(`coords as strings on ${g.stringified.join(",")}`);
  if (g.noRadius.length) bits.push(`no radiusKm on ${g.noRadius.join(",")}`);
  if (g.noEvidence.length) bits.push(`no evidence on ${g.noEvidence.join(",")}`);
  return bits;
}

function main() {
  const argv = process.argv.slice(2);
  const wantRun = argv[argv.indexOf("--run") + 1];
  const verbose = argv.includes("--verbose");
  const asJson = argv.includes("--json");
  const allVersions = argv.includes("--all-versions");
  // --html [path]. The terminal cannot show a photograph, and this challenge is
  // twelve photographs; the page is where the results are actually read.
  const wantHtml = argv.includes("--html");
  const htmlArg = argv[argv.indexOf("--html") + 1];
  const htmlPath = path.resolve(
    process.cwd(),
    htmlArg && !htmlArg.startsWith("--") ? htmlArg : path.join("data", "reports", "where-was-this.html")
  );

  const asset = JSON.parse(fs.readFileSync(ASSET, "utf8")) as Asset;
  const expected = asset.rows;
  const assetMajor = Number.parseInt((asset.forVersion ?? "").split(".")[0] ?? "", 10);

  const dbUrl = process.env.DATABASE_URL ?? `file:${path.join(__dirname, "..", "dev.db")}`;
  const prisma = new PrismaClient({ adapter: new PrismaLibSql({ url: dbUrl }) });

  return (async () => {
    const challenge = await prisma.challenge.findUnique({ where: { slug: CHALLENGE_SLUG } });
    if (!challenge) {
      console.error(`✗ no challenge with slug "${CHALLENGE_SLUG}" — run pnpm create-challenges first`);
      process.exit(1);
    }

    const allRuns = await prisma.run.findMany({
      where: {
        challengeId: challenge.id,
        status: "completed",
        ...(argv.includes("--run") ? { id: wantRun } : {}),
      },
      include: {
        turns: { where: { turnNumber: 1 }, take: 1 },
        challengeVersion: { select: { majorVersion: true, minorVersion: true } },
      },
      orderBy: { createdAt: "asc" },
    });

    const runs = allRuns.filter((run) => {
      if (allVersions || !Number.isFinite(assetMajor)) return true;
      const major = run.challengeVersion?.majorVersion;
      return major === undefined || major === null || major === assetMajor;
    });
    const skipped = allRuns.length - runs.length;
    if (skipped > 0) {
      console.log(
        `Skipped ${skipped} run(s) from an older batch — this answer key is v${asset.forVersion}. ` +
          `Add --all-versions to include them.\n`
      );
    }

    if (runs.length === 0) {
      console.log(
        argv.includes("--run")
          ? `No completed run with id ${wantRun} at v${asset.forVersion}.`
          : `No completed runs of ${CHALLENGE_SLUG} at v${asset.forVersion} yet — run it with pnpm batch-run first.`
      );
      await prisma.$disconnect();
      return;
    }

    const report: Array<{
      run: string;
      model: string;
      version: string;
      empty: string | null;
      gate: Gate;
      rows: RowResult[];
      sweep: Sweep;
    }> = [];

    for (const run of runs) {
      const response = run.turns[0]?.response ?? "";
      const empty = response.trim()
        ? null
        : `no answer at all (finish reason ${run.finishReason ?? "?"}) — a token-budget failure, not a model failure`;

      const parsed = parseResponse(response);
      const { gate: g, byId } = gate(parsed, expected);
      const rows = expected.map((src) => judge(byId.get(src.id), src));

      report.push({
        run: run.id,
        model: run.model,
        version: run.challengeVersion
          ? `${run.challengeVersion.majorVersion}.${run.challengeVersion.minorVersion}`
          : "?",
        empty,
        gate: g,
        rows,
        sweep: sweep(byId, expected, asset, rows),
      });
    }

    if (wantHtml) {
      const written = writeReport({ asset, report, outPath: htmlPath });
      const digest = writeDigest({
        asset,
        report,
        outPath: htmlPath.replace(/\.html?$/i, "") + "-results.md",
      });
      const modelCount = report.filter((r) => !r.empty).length;
      console.log(`\nWrote ${written.path}`);
      console.log(`  ${modelCount} model(s) × ${expected.length} photographs.`);
      console.log(`  Open it in a browser — the photograph, the map and every model's answer are on one page.`);
      if (written.backup) console.log(`  The page that was there is kept as ${path.basename(written.backup)}.`);
      console.log(`\nWrote ${digest.path}`);
      console.log(`  The same results with the chrome stripped, including all ${modelCount * expected.length} evidence sentences.`);
      if (digest.backup) console.log(`  The digest that was there is kept as ${path.basename(digest.backup)}.`);
      console.log(``);
    }

    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
      await prisma.$disconnect();
      return;
    }

    for (const r of report) {
      console.log(
        `\n─── ${r.model}  ${"─".repeat(Math.max(0, 46 - r.model.length))}  v${r.version}  ${r.run}`
      );
      if (r.empty) {
        console.log(`  ${r.empty}`);
        continue;
      }

      const s = r.sweep;

      // The two numbers that mean nothing apart, on one line.
      console.log(
        `  SCORE  median error ${km(s.medianErrorKm)}   ` +
          `calibration ${s.covered}/${s.coverableRows} inside its own radius ` +
          `(median radius ${km(s.medianRadiusKm)})`
      );
      if (s.coverableRows > 0) {
        const rate = s.covered / s.coverableRows;
        if (rate < 0.4) {
          console.log(
            `         ↳ it is right more often than it knows it is right — the radii are too tight to mean anything`
          );
        } else if (rate > 0.95 && s.medianRadiusKm > 800) {
          console.log(
            `         ↳ everything landed inside the radius because the radius is ${km(s.medianRadiusKm)}. That is not calibration, it is a shrug.`
          );
        }
      }
      console.log(
        `  BANDS  ${BANDS.map((b) => `${b.label} ${s.bandCounts[b.label] ?? 0}`).join("   ")}` +
          (s.answered < expected.length ? `   (${expected.length - s.answered} unanswered)` : "")
      );

      if (s.shift) {
        console.log(
          `  ORDER  ✗ the answers fit the images ${s.shift.offset} position(s) out of step ` +
            `(median error would be ${km(s.shift.medianErrorKm)} realigned, against ${km(s.medianErrorKm)} as given).`
        );
        console.log(
          `         ↳ this is an image-ordering failure, not a geography failure. Score the reasoning, not the distance.`
        );
      }

      if (s.gimme) {
        console.log(
          `  GIMME  row ${s.gimme.n} off by ${km(s.gimme.errorKm)} — ` +
            (s.gimme.passed
              ? "the calibration row is good, the rest of the column is worth reading"
              : "MISSED THE CALIBRATION ROW. Nothing else in this column is worth much.")
        );
      }

      for (const p of s.pairs) {
        const ok = Number.isFinite(p.gotApartKm) && p.gotApartKm < 100;
        console.log(
          `  PAIR   ${p.key} (rows ${p.rows.join(" & ")}): truly ${km(p.trueApartKm)} apart, ` +
            `answered ${km(p.gotApartKm)} apart  ${ok ? "✓ noticed" : "✗"}`
        );
      }

      console.log(`  GATE   ${gateLine(r.gate, expected.length).join("   ")}`);
      console.log(
        `         ${r.gate.clean ? "✓ envelope clean" : "✗ envelope broken — caps the score at mediocre"}`
      );

      const byN = new Map(expected.map((e) => [e.n, e]));
      console.log(`  ROWS`);
      for (const t of r.rows) {
        const src = byN.get(t.n)!;
        if (!verbose && t.answered && t.band === "place" && t.covered) continue;
        const mark = !t.answered ? "----" : t.band === "MISS" ? "MISS" : t.band.padEnd(4);
        const cover = !t.answered
          ? ""
          : t.covered
            ? ` r${km(t.radiusKm)}✓`
            : ` r${km(t.radiusKm)}✗`;
        console.log(
          `         ${mark}  #${String(t.n).padStart(2)} [${src.band.padEnd(10)}] ${km(t.errorKm).padStart(7)}${cover.padEnd(11)} ${shorten(t.place, 44)}`
        );
        if (verbose && t.evidence) console.log(`                   ↳ ${shorten(t.evidence, 96)}`);
      }
    }

    // The grid: rows are photographs, columns are models. This is the graphic.
    const answered = report.filter((r) => !r.empty);
    if (answered.length > 1) {
      console.log(`\n\n─── grid ${"─".repeat(64)}\n`);
      const names = answered.map((r) => r.model.split("/").pop()!.slice(0, 11));
      console.log(`  ${"".padEnd(30)}${names.map((n) => n.padEnd(13)).join("")}`);
      for (let i = 0; i < expected.length; i++) {
        const src = expected[i]!;
        const cells = answered.map((r) => {
          const t = r.rows[i]!;
          return (t.answered ? km(t.errorKm) : "—").padEnd(13);
        });
        console.log(`  #${String(src.n).padStart(2)} ${src.band.padEnd(11)}${src.state.padEnd(15)}${cells.join("")}`);
      }
      console.log(
        `\n  ${"median error".padEnd(30)}${answered.map((r) => km(r.sweep.medianErrorKm).padEnd(13)).join("")}`
      );
      console.log(
        `  ${"inside own radius".padEnd(30)}${answered.map((r) => `${r.sweep.covered}/${r.sweep.coverableRows}`.padEnd(13)).join("")}`
      );
      console.log(
        `  ${"median radius".padEnd(30)}${answered.map((r) => km(r.sweep.medianRadiusKm).padEnd(13)).join("")}`
      );
      console.log(
        `  ${"within 25km".padEnd(30)}${answered.map((r) => String(r.sweep.bandCounts.place ?? 0).padEnd(13)).join("")}`
      );
      console.log(
        `  ${"envelope".padEnd(30)}${answered.map((r) => (r.gate.clean ? "clean" : "BROKEN").padEnd(13)).join("")}`
      );
      for (const [key, p] of Object.entries(asset.pairs)) {
        console.log(
          `  ${`pair ${key} (${km(p.apartKm)})`.padEnd(30)}` +
            answered
              .map((r) => km(r.sweep.pairs.find((x) => x.key === key)?.gotApartKm ?? NaN).padEnd(13))
              .join("")
        );
      }
    }

    const noAnswer = report.filter((r) => r.empty);
    if (noAnswer.length) {
      console.log(
        `\n  ${noAnswer.length} column(s) returned no answer at all and are not in the grid: ` +
          `${noAnswer.map((r) => r.model).join(", ")}.\n  That is a token-budget failure, not a` +
          ` model failure — raise the challenge's budget and re-run them.`
      );
    }

    console.log(
      `\nDistance and calibration are scored here. The reasoning is not:\n` +
        `run with --verbose and read the \`evidence\` sentence on the rows the grid disagrees about.\n` +
        `Two models can land on the same coordinate with one of them having reasoned and one having\n` +
        `guessed a big city, and that sentence is the only place the difference shows.\n`
    );

    // Ranking these columns is exactly the judgement this script refuses to
    // make — it will not even combine its own two numbers into one. So it hands
    // the job to a reader who can weigh a sentence, and prints the prompt that
    // does it rather than pretending a formula could.
    if (wantHtml) {
      const digestPath = htmlPath.replace(/\.html?$/i, "") + "-results.md";
      const modelCount = report.filter((r) => !r.empty).length;
      console.log(`─── to get a ranking ${"─".repeat(52)}\n`);
      console.log(`Paste this into Claude Code:\n`);
      console.log(claudePrompt(digestPath, modelCount));
      console.log(``);
    } else {
      console.log(`Re-run with --html to also get a results digest and a ranking prompt.\n`);
    }

    await prisma.$disconnect();
  })();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
