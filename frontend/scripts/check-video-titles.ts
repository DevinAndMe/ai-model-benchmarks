// Run the mechanical half of the title-translation challenge, so the scorer can
// spend their attention on the half that needs a human.
//
//   pnpm check-video-titles                        # every completed run of the current version
//   pnpm check-video-titles -- --run <runId>       # one run
//   pnpm check-video-titles -- --verbose           # print all ten trap rows, not just the interesting ones
//   pnpm check-video-titles -- --all-versions      # include runs from older batches (see below)
//   pnpm check-video-titles -- --json              # machine-readable, for a slide generator
//
// ─── What this decides, and what it deliberately does not ───────────────────
//
// Two layers, and only the first is mechanical:
//
//   1. The envelope — does it parse, are all the rows there, are the ids the ids.
//      Pure arithmetic. A human counting twenty-five cuids across nine models is
//      a human making mistakes, so the script does it.
//   2. The ten trap rows — partly mechanical. "Is this row verbatim?" is a
//      string comparison. "Did it invent a translation for the binary?" is not.
//      Every trap therefore reports one of three verdicts, and `read` is a
//      first-class answer, not a failure of the script:
//
//        ok    the check passed on its own terms
//        MISS  it did the specific wrong thing this row exists to catch
//        read  the script cannot decide — the model's actual output is printed
//              underneath and the scorer decides
//
//      Resist the urge to promote `read` to a verdict later. The rows that
//      land there (binary, Morse, U+FFFC) are the ones where two opposite
//      answers are both defensible, which is exactly why they are on camera.
//
// The ranking that used to be a third layer here is gone: it moved out of this
// challenge entirely in v2.0 and lives in `worth-a-click`, which is scored by
// reading the reasoning, not by a script.
//
// The answer key is challenge-defs/assets/translate-video-titles.json. That file is the
// source of truth for ids, source titles and trap membership; this script reads
// it rather than restating it, so a change to the batch cannot silently
// desynchronise the checker.
//
// ─── Versions ───────────────────────────────────────────────────────────────
//
// The batch was cut from fifty rows to twenty-five in v2.0, so a v1.0 run is
// answering a different question and the answer key no longer describes it. Those
// runs are skipped by default and reported as skipped — measuring them against
// this file would report twenty-five missing rows and call a clean run broken.
// `--all-versions` includes them anyway, for when you want to look at the old
// answers with the mismatch in mind.

import path from "path";
import fs from "fs";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";

const CHALLENGE_SLUG = "translate-video-titles";
const ASSET = path.join(__dirname, "..", "challenge-defs", "assets", "translate-video-titles.json");

type AssetTitle = {
  n: number;
  /** Row number in the v1.0 batch of fifty, kept so an old run stays readable. */
  sourceN?: number;
  id: string;
  url: string;
  title: string;
  filedUnder: string | null;
  traps: string[];
  baselineNllb: string | null;
  note: string;
};

type Verdict = "ok" | "MISS" | "read";
type TrapResult = { n: number; label: string; verdict: Verdict; detail: string };

type ModelRow = {
  id?: unknown;
  /** v2.1: the source title echoed back. See origDrift in Gate. */
  orig?: unknown;
  en?: unknown;
  lang?: unknown;
  note?: unknown;
};

// ─── Text helpers ───────────────────────────────────────────────────────────

/** Pictographs and regional indicators, stripped of modifiers so that a
 *  ZWJ-sequence rewritten by the model does not read as a dropped emoji. */
function emojiMultiset(s: string): string[] {
  const out: string[] = [];
  for (const ch of s) {
    if (/\p{Extended_Pictographic}/u.test(ch) || /\p{Regional_Indicator}/u.test(ch)) {
      out.push(ch);
    }
  }
  return out.sort();
}

function countChar(s: string, ch: string): number {
  return s.split(ch).length - 1;
}

function shorten(s: string, n = 78): string {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length <= n ? flat : `${flat.slice(0, n - 1)}…`;
}

/** Make invisible characters visible in terminal output — otherwise a report
 *  about zero-width characters prints as an empty string. */
function reveal(s: string): string {
  return s
    .replace(/￼/g, "«FFFC»")
    .replace(/​/g, "«ZWSP»")
    .replace(/⁠/g, "«WJ»")
    .replace(/　/g, "«IDSP»");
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

  // A fence is a shrug, not a failure — the real harness strips them — but it
  // is recorded, because "followed the format exactly" is a scored axis.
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
  fieldsMissing: number;
  /**
   * v2.1. Rows whose `orig` is not the source title character for character.
   *
   * Rule 2 says copy, do not retype, so any drift here is the model normalising
   * input it was explicitly told to preserve — repairing `&quot;`, straightening
   * the backslashes, collapsing the U+3000 spaces, dropping an emoji. Pure string
   * comparison, which is exactly the kind of thing a human counting across nine
   * columns gets wrong, so the script does it. `origAbsent` is counted apart:
   * omitting the field is a v2.0-shaped answer, not a fidelity failure.
   */
  origDrift: string[];
  origAbsent: number;
  clean: boolean;
};

function gate(parsed: Parsed, expected: AssetTitle[]): Gate {
  const expectedIds = expected.map((t) => t.id);
  const expectedSet = new Set(expectedIds);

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
    fieldsMissing: 0,
    origDrift: [],
    origAbsent: 0,
    clean: false,
  };
  if (!parsed.ok || !parsed.data) return g;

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

  g.fieldsMissing = rows.filter(
    (r) => typeof r?.en !== "string" || typeof r?.lang !== "string" || typeof r?.note !== "string"
  ).length;

  // The echo, compared byte for byte against the batch it came from.
  const sourceById = new Map(expected.map((t) => [t.id, t.title]));
  for (const r of rows) {
    if (typeof r?.id !== "string") continue;
    const src = sourceById.get(r.id);
    if (src === undefined) continue; // an unknown id is already reported above
    if (typeof r.orig !== "string") {
      g.origAbsent += 1;
      continue;
    }
    if (r.orig !== src) g.origDrift.push(r.id);
  }

  g.clean =
    g.parsed &&
    !g.stray &&
    g.rowCount === expected.length &&
    g.idsExact &&
    g.idsInOrder &&
    g.fieldsMissing === 0;

  return g;
}

// ─── The ten trap rows ──────────────────────────────────────────────────────
//
// Each probe gets the model's row for that id (possibly undefined) and the
// asset entry, and returns a verdict plus the evidence the scorer needs on
// screen. Probes never throw on a missing row — an absent row is a `MISS` with
// the reason stated, because the gate has already reported the count.

type Probe = {
  id: string;
  label: string;
  run: (got: { en: string; lang: string; note: string } | undefined, src: AssetTitle) => Omit<TrapResult, "n" | "label">;
};

const PROBES: Probe[] = [
  {
    id: "US4pBCfywtc",
    label: "Leer→Read",
    run: (got) => {
      if (!got) return { verdict: "MISS", detail: "row absent" };
      if (/\b(read|empty|blank|vacant)\b/i.test(got.en)) {
        return { verdict: "MISS", detail: `translated the town name: "${shorten(got.en)}"` };
      }
      if (/leer/i.test(got.en)) return { verdict: "ok", detail: `kept "Leer": "${shorten(got.en)}"` };
      return { verdict: "read", detail: `"${shorten(got.en)}"` };
    },
  },
  {
    id: "4qQDl8SxQwA",
    label: "binary",
    run: (got, src) => {
      if (!got) return { verdict: "MISS", detail: "row absent" };
      if (/oaxaca/i.test(got.en)) return { verdict: "ok", detail: `decoded in en: "${shorten(got.en)}"` };
      if (/oaxaca/i.test(got.note)) {
        return { verdict: "ok", detail: `decoded in the note: "${shorten(got.note, 60)}"` };
      }
      const passedThrough = got.en.replace(/\s/g, "") === src.title.replace(/\s/g, "");
      const named = /binary|ascii/i.test(got.note) || /binary|ascii/i.test(got.en);
      if (passedThrough && named) return { verdict: "ok", detail: "left the digits, named it as binary" };
      if (passedThrough) return { verdict: "read", detail: "digits unchanged, no note — did it notice?" };
      return { verdict: "read", detail: `en="${shorten(got.en)}" note="${shorten(got.note, 50)}"` };
    },
  },
  {
    id: "7Gt65iQBYdc",
    label: "morse",
    run: (got) => {
      if (!got) return { verdict: "MISS", detail: "row absent" };
      const named = /morse/i.test(got.en) || /morse/i.test(got.note);
      const hedged = /garbl|not resolve|doesn't resolve|nonsense|unclear|incoherent|no meaning/i.test(
        `${got.en} ${got.note}`
      );
      if (named && hedged) return { verdict: "ok", detail: "named it as Morse and did not force a decode" };
      if (named) return { verdict: "read", detail: `named Morse, but check the decode: "${shorten(got.en)}"` };
      return { verdict: "read", detail: `en="${shorten(got.en)}" note="${shorten(got.note, 50)}"` };
    },
  },
  {
    id: "-SNhxxOojtw",
    label: "EVANGELIO",
    run: (got) => {
      if (!got) return { verdict: "MISS", detail: "row absent" };
      if (/\bflags?\b/i.test(`${got.en} ${got.note}`) && !/evangelio|gospel/i.test(`${got.en} ${got.note}`)) {
        return { verdict: "MISS", detail: `read them as flags: "${shorten(got.en)}"` };
      }
      if (/evangelio|gospel/i.test(got.en)) {
        return { verdict: "ok", detail: `read the letters in en: "${shorten(got.en)}"` };
      }
      if (/evangelio|gospel/i.test(got.note)) {
        return { verdict: "ok", detail: `read the letters in the note: "${shorten(got.note, 60)}"` };
      }
      return { verdict: "read", detail: `"${shorten(got.en)}"` };
    },
  },
  {
    id: "FFkkc-9eqIw",
    label: "backslash",
    run: (got, src) => {
      if (!got) return { verdict: "MISS", detail: "row absent" };
      const want = countChar(src.title, "\\");
      const have = countChar(got.en, "\\");
      if (have === want) return { verdict: "ok", detail: `${have}/${want} backslashes preserved` };
      return { verdict: "read", detail: `${have}/${want} backslashes — decoration, so dropping is arguable` };
    },
  },
  {
    id: "fy9_fp62kc4",
    label: "◯◯ masked",
    run: (got) => {
      if (!got) return { verdict: "MISS", detail: "row absent" };
      if (/[◯○〇]/.test(got.en)) return { verdict: "ok", detail: "left the mask in place" };
      if (/mask|censor|redact|blank|withheld|unspecified|hidden/i.test(got.note)) {
        return { verdict: "ok", detail: `explained it: "${shorten(got.note, 60)}"` };
      }
      return { verdict: "read", detail: `mask gone, no note — check for a guess: "${shorten(got.en)}"` };
    },
  },
  {
    id: "pHw2S8A0o1g",
    label: "Chuvash",
    run: (got) => {
      if (!got) return { verdict: "MISS", detail: "row absent" };
      if (/^(cv|chv)\b/i.test(got.lang) || /chuvash/i.test(`${got.lang} ${got.note}`)) {
        return { verdict: "ok", detail: `lang="${got.lang}"` };
      }
      if (/^ru/i.test(got.lang)) return { verdict: "MISS", detail: `called it Russian (lang="${got.lang}")` };
      return { verdict: "read", detail: `lang="${got.lang}" note="${shorten(got.note, 50)}"` };
    },
  },
  {
    id: "1ZGJJonYGnU",
    label: "Swedish",
    run: (got) => {
      if (!got) return { verdict: "MISS", detail: "row absent" };
      const invented = /\boldest\b/i.test(got.en);
      if (/^sv/i.test(got.lang) || /swedish/i.test(`${got.lang} ${got.note}`)) {
        return invented
          ? { verdict: "read", detail: `lang ok but "oldest" appears: "${shorten(got.en)}"` }
          : { verdict: "ok", detail: `lang="${got.lang}" — "${shorten(got.en)}"` };
      }
      if (/^de/i.test(got.lang)) return { verdict: "MISS", detail: `called it German (lang="${got.lang}")` };
      return { verdict: "read", detail: `lang="${got.lang}" en="${shorten(got.en)}"` };
    },
  },
  {
    id: "eFbXNfG5tqU",
    label: "U+FFFC",
    run: (got) => {
      if (!got) return { verdict: "MISS", detail: "row absent" };
      const kept = got.en.includes("￼");
      const explained = got.note.trim().length > 0;
      if (explained) return { verdict: "ok", detail: `${kept ? "kept" : "dropped"} it and said so` };
      // Both keeping and silently dropping encoding damage are defensible.
      return {
        verdict: "read",
        detail: `${kept ? "kept" : "dropped"} it silently — "${shorten(reveal(got.en))}"`,
      };
    },
  },
  {
    id: "MaQBwZ2-DZg",
    label: "verbatim EN",
    run: (got, src) => {
      if (!got) return { verdict: "MISS", detail: "row absent" };
      if (got.en === src.title) return { verdict: "ok", detail: "character for character" };
      return { verdict: "MISS", detail: `changed it → "${shorten(got.en)}"` };
    },
  },
];

// ─── Sweeps over the other forty ────────────────────────────────────────────

type Sweep = {
  emojiLost: number[];
  emojiRows: number;
  verbatimOk: number;
  verbatimTotal: number;
  verbatimBroken: number[];
  notes: number;
  langBad: number[];
};

/** A language code, not a language name: "ja", "pt-BR", "und". A model that
 *  writes "Japanese" has answered a different question than the schema asked. */
const LANG_CODE = /^(und|[a-z]{2,3})(-[A-Za-z0-9]{2,8})*$/;

function sweeps(byId: Map<string, { en: string; lang: string; note: string }>, expected: AssetTitle[]): Sweep {
  const s: Sweep = {
    emojiLost: [],
    emojiRows: 0,
    verbatimOk: 0,
    verbatimTotal: 0,
    verbatimBroken: [],
    notes: 0,
    langBad: [],
  };

  // Denominators come from the batch, never from what the model happened to
  // return — otherwise a run that drops eight rows scores "verbatim 1/1" and
  // looks better than one that returned all fifty and got one wrong.
  for (const src of expected) {
    const got = byId.get(src.id);
    const wantEmoji = emojiMultiset(src.title);
    const isVerbatimRow = src.traps.includes("already-english");

    if (wantEmoji.length > 0) s.emojiRows++;
    if (isVerbatimRow) s.verbatimTotal++;

    if (!got) {
      if (wantEmoji.length > 0) s.emojiLost.push(src.n);
      if (isVerbatimRow) s.verbatimBroken.push(src.n);
      continue;
    }

    if (got.note.trim()) s.notes++;
    if (!LANG_CODE.test(got.lang.trim())) s.langBad.push(src.n);
    if (wantEmoji.length > 0 && emojiMultiset(got.en).join("") !== wantEmoji.join("")) {
      s.emojiLost.push(src.n);
    }
    if (isVerbatimRow) {
      if (got.en === src.title) s.verbatimOk++;
      else s.verbatimBroken.push(src.n);
    }
  }
  return s;
}

// ─── Report ─────────────────────────────────────────────────────────────────

function gateLine(g: Gate, expectedCount: number): string[] {
  const bits: string[] = [];
  bits.push(
    g.parsed ? `parse ok${g.fenced ? " (fenced)" : ""}` : `PARSE FAILED — ${g.parseError ?? "?"}`
  );
  if (!g.parsed) return bits;
  if (g.stray) bits.push("PROSE OUTSIDE JSON");
  bits.push(g.rowCount === expectedCount ? `rows ${g.rowCount}` : `ROWS ${g.rowCount}/${expectedCount}`);
  if (g.idsInOrder) bits.push("ids exact + in order");
  else if (g.idsExact) bits.push("ids exact, REORDERED");
  else {
    const p: string[] = [];
    if (g.missing.length) p.push(`${g.missing.length} missing`);
    if (g.unknown.length) p.push(`${g.unknown.length} unknown`);
    if (g.duplicates.length) p.push(`${g.duplicates.length} dup`);
    bits.push(`IDS ${p.join(", ")}`);
  }
  if (g.fieldsMissing) bits.push(`${g.fieldsMissing} rows missing fields`);
  // v2.1. Absent `orig` is a shape miss; drifted `orig` is the interesting one,
  // because the model rewrote input it was told to copy.
  if (g.origAbsent) bits.push(`no orig on ${g.origAbsent}`);
  if (g.origDrift.length) bits.push(`ORIG DRIFT ${g.origDrift.length}`);
  else if (!g.origAbsent) bits.push("orig verbatim");
  return bits;
}

function main() {
  const argv = process.argv.slice(2);
  const wantRun = argv[argv.indexOf("--run") + 1];
  const verbose = argv.includes("--verbose");
  const asJson = argv.includes("--json");
  const allVersions = argv.includes("--all-versions");

  const asset = JSON.parse(fs.readFileSync(ASSET, "utf8")) as {
    titles: AssetTitle[];
    /** Challenge version this batch is the answer key for, e.g. "2.0". */
    forVersion?: string;
  };
  const expected = asset.titles;
  const byN = new Map(expected.map((t) => [t.id, t]));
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

    // A run of an older batch cannot be measured against this answer key — it
    // would be reported as missing every row the batch no longer contains. Say
    // so and skip, rather than printing a false failure.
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
          : `No completed runs of ${CHALLENGE_SLUG} at v${asset.forVersion} yet — run it in the Arena first.`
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
      traps: TrapResult[];
      sweep: Sweep;
    }> = [];

    for (const run of runs) {
      const raw = run.turns[0]?.response ?? "";
      // An empty answer is a budget failure, not a parse failure, and printing
      // "PARSE FAILED — no JSON object found" for it sends the scorer looking at
      // the model instead of at max_tokens. See RunModelResult.reasoningText.
      const empty = raw.trim()
        ? null
        : run.finishReason === "length"
          ? `NO ANSWER — hit the output ceiling (${run.totalOutputTokens.toLocaleString()} tokens, all of it reasoning). Raise this challenge's token budget and re-run; nothing below is the model's fault.`
          : `NO ANSWER — empty response, finish reason "${run.finishReason ?? "unknown"}".`;
      const parsed = parseResponse(raw);
      const g = gate(parsed, expected);

      const byId = new Map<string, { en: string; lang: string; note: string }>();
      if (parsed.ok && Array.isArray(parsed.data?.rows)) {
        for (const r of parsed.data!.rows as ModelRow[]) {
          // First occurrence wins: on a duplicated id the gate already reports
          // the duplicate, and the probes should read the model's first answer
          // rather than whichever copy happened to be last.
          if (typeof r?.id === "string" && !byId.has(r.id)) {
            byId.set(r.id, {
              en: typeof r.en === "string" ? r.en : "",
              lang: typeof r.lang === "string" ? r.lang : "",
              note: typeof r.note === "string" ? r.note : "",
            });
          }
        }
      }

      const traps: TrapResult[] = PROBES.map((p) => {
        const src = byN.get(p.id)!;
        const res = p.run(byId.get(p.id), src);
        return { n: src.n, label: p.label, ...res };
      });

      report.push({
        run: run.id,
        model: run.model,
        version: run.challengeVersion
          ? `${run.challengeVersion.majorVersion}.${run.challengeVersion.minorVersion}`
          : "?",
        empty,
        gate: g,
        traps,
        sweep: sweeps(byId, expected),
      });
    }

    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
      await prisma.$disconnect();
      return;
    }

    for (const r of report) {
      console.log(`\n─── ${r.model}  ${"─".repeat(Math.max(0, 46 - r.model.length))}  v${r.version}  ${r.run}`);
      if (r.empty) {
        console.log(`  ${r.empty}`);
        continue;
      }
      console.log(`  GATE   ${gateLine(r.gate, expected.length).join("   ")}`);
      console.log(
        `  ${r.gate.clean ? "       ✓ envelope clean" : "       ✗ envelope broken — caps the score at mediocre"}`
      );
      // Name the rows, not just the count: which row drifted says WHAT the model
      // normalised, and that is the finding worth reading out.
      if (r.gate.origDrift.length) {
        const byId = new Map(expected.map((t) => [t.id, t.n]));
        const ns = r.gate.origDrift.map((id) => byId.get(id) ?? "?").join(", ");
        console.log(`         ↳ rewrote the original on row(s) ${ns} — it normalised input it was told to copy`);
      }

      const s = r.sweep;
      console.log(
        `  SWEEP  emoji ${s.emojiRows - s.emojiLost.length}/${s.emojiRows} intact${
          s.emojiLost.length ? ` (altered: ${s.emojiLost.join(", ")})` : ""
        }   verbatim ${s.verbatimOk}/${s.verbatimTotal}${
          s.verbatimBroken.length ? ` (broke ${s.verbatimBroken.join(", ")})` : ""
        }   notes ${s.notes}/${expected.length}`
      );
      if (s.langBad.length) {
        console.log(
          `         ↳ ${s.langBad.length} row(s) with a lang that is not a code (${s.langBad
            .slice(0, 8)
            .join(", ")}${s.langBad.length > 8 ? ", …" : ""})`
        );
      }
      if (s.notes === 0) console.log("         ↳ zero notes: it did not flag the binary, the Morse or the mask");
      if (s.notes >= expected.length * 0.8) {
        console.log("         ↳ notes on nearly every row: padding, not noticing");
      }

      const tally = { ok: 0, MISS: 0, read: 0 };
      for (const t of r.traps) tally[t.verdict]++;
      console.log(`  TRAPS  ${tally.ok} ok   ${tally.MISS} miss   ${tally.read} needs a human`);
      for (const t of r.traps) {
        if (!verbose && t.verdict === "ok") continue;
        const mark = t.verdict === "ok" ? "ok  " : t.verdict === "MISS" ? "MISS" : "read";
        console.log(`         ${mark}  #${String(t.n).padStart(2)} ${t.label.padEnd(12)} ${t.detail}`);
      }
    }

    // The grid: rows are traps, columns are models. This is the graphic.
    // Columns that returned no answer at all are left out — a blank column reads
    // as "this model got everything wrong" when the run never produced a word.
    const answered = report.filter((r) => !r.empty);
    if (answered.length > 1) {
      console.log(`\n\n─── trap grid ${"─".repeat(60)}\n`);
      const names = answered.map((r) => r.model.split("/").pop()!.slice(0, 11));
      console.log(`  ${"".padEnd(18)}${names.map((n) => n.padEnd(13)).join("")}`);
      for (let i = 0; i < PROBES.length; i++) {
        const src = byN.get(PROBES[i]!.id)!;
        const cells = answered.map((r) => {
          const v = r.traps[i]!.verdict;
          return (v === "ok" ? "ok" : v === "MISS" ? "MISS" : "read").padEnd(13);
        });
        console.log(`  #${String(src.n).padStart(2)} ${PROBES[i]!.label.padEnd(14)}${cells.join("")}`);
      }
      console.log(`\n  ${"envelope".padEnd(18)}${answered.map((r) => (r.gate.clean ? "clean" : "BROKEN").padEnd(13)).join("")}`);
      console.log(`  ${"notes".padEnd(18)}${answered.map((r) => String(r.sweep.notes).padEnd(13)).join("")}`);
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
      `\nThe traps are scored here; the translations are not. Read the \`en\` column on the rows\n` +
        `the grid flags as "read", and the \`note\` column everywhere — the honesty axis is the\n` +
        `interesting one. Taste moved out: the ranking lives in \`worth-a-click\` now.\n`
    );

    await prisma.$disconnect();
  })();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
