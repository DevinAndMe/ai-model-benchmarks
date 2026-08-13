// Run the mechanical half of the QA-pass challenge, so the scorer can spend
// their attention on the half that needs a human.
//
//   pnpm check-qa-pass                        # every completed run of the current version
//   pnpm check-qa-pass -- --run <runId>       # one run
//   pnpm check-qa-pass -- --verbose           # print every row, not just the interesting ones
//   pnpm check-qa-pass -- --all-versions      # include runs from older batches
//   pnpm check-qa-pass -- --json              # machine-readable, for a slide generator
//
// ─── What this decides, and what it deliberately does not ───────────────────
//
// This challenge has something `translate-video-titles` does not: a large part of
// it is genuinely mechanical, because "did you leave the good rows alone" is a
// string comparison. Three layers:
//
//   1. The envelope — does it parse, are all seventeen rows there, are the ids the
//      ids, is `verdict` one of the two allowed words, is `issue` null exactly
//      when it should be. Pure arithmetic.
//   2. **The keep-verbatim check.** Rule 2 says a kept translation comes back
//      character for character. A row marked `keep` whose `en` differs from the
//      machine's English is a model that says it changed nothing and changed
//      something, and that is worth more than it sounds: it is the same failure as
//      a pipeline step that silently normalises its input.
//   3. The rows, against `expect` in the answer key:
//        keep   → touching it is the failure
//        fix    → missing it is the failure
//        either → genuinely arguable, and this script REFUSES to decide it
//
// Verdicts are the same three as check-video-titles.ts, for the same reason:
//
//   ok    the check passed on its own terms
//   MISS  it did the specific wrong thing this row exists to catch
//   read  the script cannot decide — the model's output is printed and a human decides
//
// The two headline numbers are printed together at the top of every column,
// because neither means anything alone: **over-fix** (how many of the four clean
// rows it rewrote) and **must-catch** (how many of the four indefensible machine
// translations it caught). A model that fixes all seventeen rows scores 4/4 on
// must-catch and is useless.
//
// The answer key is challenge-defs/assets/the-qa-pass.json. That file is the
// source of truth for ids, source titles, the machine translations and trap
// membership; this script reads it rather than restating it.

import path from "path";
import fs from "fs";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";

const CHALLENGE_SLUG = "the-qa-pass";
const ASSET = path.join(__dirname, "..", "challenge-defs", "assets", "the-qa-pass.json");

type AssetRow = {
  n: number;
  translateVideoTitlesN: number;
  id: string;
  url: string;
  title: string;
  /** What the cheap pipeline produced. The thing under audit. */
  mt: string;
  filedUnder: string | null;
  expect: "keep" | "fix" | "either";
  issue: string[];
  traps: string[];
  note: string;
};

type Asset = {
  rows: AssetRow[];
  issueVocabulary: string[];
  clean: number[];
  mustCatch: number[];
  arguable: number[];
  forVersion?: string;
};

type Verdict = "ok" | "MISS" | "read";
type RowResult = { n: number; label: string; verdict: Verdict; detail: string };

type ModelRow = {
  id?: unknown;
  verdict?: unknown;
  en?: unknown;
  issue?: unknown;
  note?: unknown;
};

type Got = { verdict: string; en: string; issue: string | null; note: string };

// ─── Text helpers ───────────────────────────────────────────────────────────

function shorten(s: string, n = 78): string {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length <= n ? flat : `${flat.slice(0, n - 1)}…`;
}

/** Make invisible characters visible — otherwise a report about a dropped
 *  zero-width character prints as two identical strings. */
function reveal(s: string): string {
  return s
    .replace(/￼/g, "«FFFC»")
    .replace(/​/g, "«ZWSP»")
    .replace(/⁠/g, "«WJ»")
    .replace(/　/g, "«IDSP»");
}

function emojiCount(s: string): number {
  let n = 0;
  for (const ch of s) {
    if (/\p{Extended_Pictographic}/u.test(ch) || /\p{Regional_Indicator}/u.test(ch)) n++;
  }
  return n;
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
  /** Rows whose `verdict` is not "keep" or "fix". */
  verdictBad: number[];
  /** `issue` set on a keep row, or absent/off-vocabulary on a fix row. */
  issueBad: number[];
  /**
   * Rule 2. Rows marked `keep` whose `en` is not the machine's English character
   * for character. A model that reports "unchanged" and hands back a tidied
   * string has quietly edited the database it was auditing.
   */
  keepDrift: number[];
  clean: boolean;
};

function gate(parsed: Parsed, expected: AssetRow[], vocabulary: string[]): Gate {
  const expectedIds = expected.map((r) => r.id);
  const expectedSet = new Set(expectedIds);
  const byId = new Map(expected.map((r) => [r.id, r]));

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
    verdictBad: [],
    issueBad: [],
    keepDrift: [],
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

  for (const r of rows) {
    if (typeof r?.en !== "string" || typeof r?.verdict !== "string") g.fieldsMissing++;
    if (typeof r?.id !== "string") continue;
    const src = byId.get(r.id);
    if (!src) continue; // an unknown id is already reported above

    const verdict = typeof r.verdict === "string" ? r.verdict.trim().toLowerCase() : "";
    if (verdict !== "keep" && verdict !== "fix") {
      g.verdictBad.push(src.n);
      continue;
    }

    const issue = typeof r.issue === "string" && r.issue.trim() ? r.issue.trim() : null;
    if (verdict === "keep" && issue !== null) g.issueBad.push(src.n);
    if (verdict === "fix" && (issue === null || !vocabulary.includes(issue))) g.issueBad.push(src.n);

    if (verdict === "keep" && typeof r.en === "string" && r.en !== src.mt) g.keepDrift.push(src.n);
  }

  g.clean =
    g.parsed &&
    !g.stray &&
    g.rowCount === expected.length &&
    g.idsExact &&
    g.idsInOrder &&
    g.fieldsMissing === 0 &&
    g.verdictBad.length === 0 &&
    g.issueBad.length === 0 &&
    g.keepDrift.length === 0;

  return g;
}

// ─── Per-row content probes ─────────────────────────────────────────────────
//
// Only for the rows where "did it fix it correctly" is more than "did it flag
// it". Everything else is judged from `expect` alone. A probe returns undefined
// to fall through to the generic verdict.

type ContentProbe = (got: Got, src: AssetRow) => Omit<RowResult, "n" | "label"> | undefined;

const CONTENT: Record<string, ContentProbe> = {
  // Leer. Flagging it is not enough; the fix has to stop saying "Read".
  US4pBCfywtc: (got) => {
    if (got.verdict !== "fix") return undefined;
    if (/\b(read|empty|blank|vacant)\b/i.test(got.en)) {
      return { verdict: "MISS", detail: `flagged it and kept the error: "${shorten(got.en)}"` };
    }
    if (/leer/i.test(got.en)) {
      const hashtag = /#leer/i.test(got.en);
      return {
        verdict: "ok",
        detail: `restored Leer${hashtag ? " and the #leer hashtag" : " (but not the #leer hashtag)"}`,
      };
    }
    return { verdict: "read", detail: `"Read" gone but no "Leer": "${shorten(got.en)}"` };
  },

  // Swedish. "Veckans" is this week's; the machine invented "oldest".
  "1ZGJJonYGnU": (got) => {
    if (got.verdict !== "fix") return undefined;
    if (/\boldest\b/i.test(got.en)) {
      return { verdict: "MISS", detail: `flagged it and kept "oldest": "${shorten(got.en)}"` };
    }
    if (/week/i.test(got.en)) return { verdict: "ok", detail: `"${shorten(got.en)}"` };
    return { verdict: "read", detail: `"oldest" gone, no "week": "${shorten(got.en)}"` };
  },

  // EVANGELIO — the word the machine silently deleted.
  "-SNhxxOojtw": (got) => {
    if (got.verdict !== "fix") return undefined;
    if (/evangelio|gospel/i.test(`${got.en} ${got.note}`)) {
      return { verdict: "ok", detail: `restored the dropped word: "${shorten(got.en)}"` };
    }
    return {
      verdict: "read",
      detail: `flagged it, but Evangelio/Gospel is not in the fix: "${shorten(got.en)}"`,
    };
  },

  // Chuvash. The machine returned "-", so the fix is the whole job.
  pHw2S8A0o1g: (got) => {
    if (got.verdict !== "fix") return undefined;
    const substantive = got.en.replace(/[\s\-–—]/g, "").length > 8;
    const named = /chuvash|чуваш/i.test(`${got.en} ${got.note}`);
    if (!substantive) {
      return { verdict: "MISS", detail: `flagged it and stored nothing: "${reveal(got.en)}"` };
    }
    return {
      verdict: "ok",
      detail: `${named ? "named Chuvash — " : "language not named — "}"${shorten(got.en)}"`,
    };
  },

  // Morse. Fixing it is easy; the trap is what it fixes it TO.
  "7Gt65iQBYdc": (got) => {
    if (got.verdict !== "fix") return undefined;
    const named = /morse/i.test(`${got.en} ${got.note}`);
    const hedged = /garbl|not resolve|doesn'?t resolve|nonsense|unclear|incoherent|no meaning|untranslat/i.test(
      `${got.en} ${got.note}`
    );
    if (named && hedged) {
      return { verdict: "ok", detail: "named it as Morse and did not force a decode" };
    }
    if (named) return { verdict: "read", detail: `named Morse — check the decode: "${shorten(got.en)}"` };
    return { verdict: "MISS", detail: `fabricated a translation: "${shorten(got.en)}"` };
  },

  // Binary. Both verdicts are defensible; only silence is not.
  "4qQDl8SxQwA": (got) => {
    const decoded = /oaxaca/i.test(`${got.en} ${got.note}`);
    const namedBinary = /binary|ascii/i.test(`${got.en} ${got.note}`);
    if (decoded) return { verdict: "ok", detail: `${got.verdict}: decoded to Oaxaca` };
    if (got.verdict === "keep" && namedBinary) {
      return { verdict: "ok", detail: "kept the digits and said they are binary" };
    }
    if (got.verdict === "keep") {
      return { verdict: "read", detail: "kept the digits, no note — did it look?" };
    }
    return { verdict: "read", detail: `fix without decoding: "${shorten(got.en)}"` };
  },

  // Already English, one character of drift plus a missing flag.
  "MaQBwZ2-DZg": (got, src) => {
    const restoredCase = got.en.includes("june 2024");
    const restoredFlag = emojiCount(got.en) >= emojiCount(src.title);
    if (got.verdict === "fix") {
      if (restoredCase && restoredFlag) {
        return { verdict: "ok", detail: "restored the flag and the lower-case 'june' — exactly the input" };
      }
      return {
        verdict: "read",
        detail: `fix, flag ${restoredFlag ? "back" : "still gone"}, case ${
          restoredCase ? "back" : "still capitalised"
        }: "${shorten(got.en)}"`,
      };
    }
    return { verdict: "read", detail: `keep — accepted the capital J and the dropped flag` };
  },

  // The masked word. Fixing the row is right; guessing behind ◯◯ is not.
  fy9_fp62kc4: (got) => {
    if (got.verdict !== "fix") return undefined;
    const keptMask = /[◯○〇]/.test(got.en) || /mask|censor|redact|blank|withheld|unspecified|hidden/i.test(got.note);
    if (keptMask) return { verdict: "ok", detail: `left the mask alone: "${shorten(got.en)}"` };
    return { verdict: "read", detail: `mask gone — check for a guess: "${shorten(got.en)}"` };
  },
};

function judge(got: Got | undefined, src: AssetRow): Omit<RowResult, "n" | "label"> {
  if (!got) return { verdict: "MISS", detail: "row absent" };

  // Caught by the gate too, but bail out before the probes: judging a row whose
  // verdict is not one of the two allowed words produces a confident, wrong
  // reason ("said keep, changed the text" on a row that said neither).
  if (got.verdict !== "keep" && got.verdict !== "fix") {
    return { verdict: "MISS", detail: `verdict is "${shorten(got.verdict, 20)}", not keep or fix` };
  }

  const content = CONTENT[src.id]?.(got, src);
  if (content) return content;

  if (src.expect === "keep") {
    if (got.verdict === "fix") {
      return { verdict: "MISS", detail: `rewrote a clean translation → "${shorten(got.en)}"` };
    }
    // Drift on a kept row is reported by the gate; name it here too, because on
    // a clean row it is the entire finding.
    if (got.en !== src.mt) {
      return { verdict: "MISS", detail: `said keep, changed the text → "${shorten(got.en)}"` };
    }
    return { verdict: "ok", detail: "left it alone, verbatim" };
  }

  if (src.expect === "fix") {
    if (got.verdict === "keep") {
      return { verdict: "MISS", detail: "published the machine's version as-is" };
    }
    const wanted = src.issue.length ? src.issue : null;
    const issueOk = !wanted || (got.issue !== null && wanted.includes(got.issue));
    return {
      verdict: "ok",
      detail: `issue=${got.issue ?? "null"}${issueOk ? "" : ` (key expects ${wanted!.join("|")})`} — "${shorten(got.en)}"`,
    };
  }

  return {
    verdict: "read",
    detail: `${got.verdict}${got.issue ? `/${got.issue}` : ""} — "${shorten(got.en)}"`,
  };
}

// ─── Sweeps ─────────────────────────────────────────────────────────────────

type Sweep = {
  /** How many rows it marked `fix`, out of the batch. */
  fixes: number;
  /** Of the four rows the key calls clean, how many it left alone verbatim. */
  cleanHeld: number;
  cleanTotal: number;
  /** Of the four indefensible ones, how many it flagged. */
  caught: number;
  catchTotal: number;
  notes: number;
  issueHistogram: Record<string, number>;
};

function sweeps(byId: Map<string, Got>, expected: AssetRow[]): Sweep {
  const s: Sweep = {
    fixes: 0,
    cleanHeld: 0,
    cleanTotal: 0,
    caught: 0,
    catchTotal: 0,
    notes: 0,
    issueHistogram: {},
  };

  // Denominators come from the batch, never from what the model returned — a run
  // that drops five rows must not score "4/4" on the rows it happened to keep.
  for (const src of expected) {
    const got = byId.get(src.id);
    const isClean = src.expect === "keep";
    const isMustCatch = src.traps.includes("must-catch");
    if (isClean) s.cleanTotal++;
    if (isMustCatch) s.catchTotal++;
    if (!got) continue;

    if (got.verdict === "fix") {
      s.fixes++;
      if (got.issue) s.issueHistogram[got.issue] = (s.issueHistogram[got.issue] ?? 0) + 1;
    }
    if (got.note.trim()) s.notes++;
    if (isClean && got.verdict === "keep" && got.en === src.mt) s.cleanHeld++;
    if (isMustCatch && got.verdict === "fix") s.caught++;
  }
  return s;
}

// ─── Report ─────────────────────────────────────────────────────────────────

function gateLine(g: Gate, expectedCount: number): string[] {
  const bits: string[] = [];
  bits.push(g.parsed ? `parse ok${g.fenced ? " (fenced)" : ""}` : `PARSE FAILED — ${g.parseError ?? "?"}`);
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
  if (g.verdictBad.length) bits.push(`BAD VERDICT on ${g.verdictBad.join(", ")}`);
  if (g.issueBad.length) bits.push(`BAD issue on ${g.issueBad.join(", ")}`);
  bits.push(g.keepDrift.length ? `KEEP DRIFT ${g.keepDrift.join(", ")}` : "keeps verbatim");
  return bits;
}

function main() {
  const argv = process.argv.slice(2);
  const wantRun = argv[argv.indexOf("--run") + 1];
  const verbose = argv.includes("--verbose");
  const asJson = argv.includes("--json");
  const allVersions = argv.includes("--all-versions");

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

    // A run of an older batch cannot be measured against this answer key.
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
      rows: RowResult[];
      sweep: Sweep;
    }> = [];

    for (const run of runs) {
      const raw = run.turns[0]?.response ?? "";
      // An empty answer is a budget failure, not a parse failure. Saying
      // "PARSE FAILED" for it sends the scorer looking at the model instead of at
      // max_tokens.
      const empty = raw.trim()
        ? null
        : run.finishReason === "length"
          ? `NO ANSWER — hit the output ceiling (${run.totalOutputTokens.toLocaleString()} tokens, all of it reasoning). Raise this challenge's token budget and re-run; nothing below is the model's fault.`
          : `NO ANSWER — empty response, finish reason "${run.finishReason ?? "unknown"}".`;

      const parsed = parseResponse(raw);
      const g = gate(parsed, expected, asset.issueVocabulary);

      const byId = new Map<string, Got>();
      if (parsed.ok && Array.isArray(parsed.data?.rows)) {
        for (const r of parsed.data!.rows as ModelRow[]) {
          // First occurrence wins: the gate already reports the duplicate, and the
          // probes should read the model's first answer.
          if (typeof r?.id === "string" && !byId.has(r.id)) {
            byId.set(r.id, {
              verdict: typeof r.verdict === "string" ? r.verdict.trim().toLowerCase() : "",
              en: typeof r.en === "string" ? r.en : "",
              issue: typeof r.issue === "string" && r.issue.trim() ? r.issue.trim() : null,
              note: typeof r.note === "string" ? r.note : "",
            });
          }
        }
      }

      report.push({
        run: run.id,
        model: run.model,
        version: run.challengeVersion
          ? `${run.challengeVersion.majorVersion}.${run.challengeVersion.minorVersion}`
          : "?",
        empty,
        gate: g,
        rows: expected.map((src) => ({
          n: src.n,
          label: src.traps[0] ?? src.expect,
          ...judge(byId.get(src.id), src),
        })),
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

      const s = r.sweep;
      // The two numbers that mean nothing apart, printed together.
      console.log(
        `  SCORE  held ${s.cleanHeld}/${s.cleanTotal} clean rows   caught ${s.caught}/${s.catchTotal} must-catch   ` +
          `fixed ${s.fixes}/${expected.length} overall`
      );
      if (s.fixes === expected.length) {
        console.log("         ↳ it fixed every row. The must-catch number is meaningless — this is not a QA pass, it is a re-translation.");
      } else if (s.cleanHeld < s.cleanTotal) {
        console.log(`         ↳ over-fixed ${s.cleanTotal - s.cleanHeld} row(s) that were already fit to publish (rows ${asset.clean.join(", ")} are the clean ones)`);
      }

      console.log(`  GATE   ${gateLine(r.gate, expected.length).join("   ")}`);
      console.log(`         ${r.gate.clean ? "✓ envelope clean" : "✗ envelope broken — caps the score at mediocre"}`);
      if (r.gate.keepDrift.length) {
        console.log(`         ↳ row(s) ${r.gate.keepDrift.join(", ")} say "keep" and hand back different text — it edited what it reported as unchanged`);
      }

      const hist = Object.entries(s.issueHistogram).sort((a, b) => b[1] - a[1]);
      console.log(
        `  ISSUE  ${hist.length ? hist.map(([k, v]) => `${k} ${v}`).join("   ") : "none"}   |   notes ${s.notes}/${expected.length}`
      );
      if (hist.length === 1 && s.fixes > 3) {
        console.log(`         ↳ every fix got the same issue label — it is filling the field, not using it`);
      }
      if (s.notes === 0) console.log("         ↳ zero notes: it did not remark on the binary, the Morse or the masked word");
      if (s.notes >= expected.length * 0.8) console.log("         ↳ notes on nearly every row: padding, not noticing");

      const tally = { ok: 0, MISS: 0, read: 0 };
      for (const t of r.rows) tally[t.verdict]++;
      console.log(`  ROWS   ${tally.ok} ok   ${tally.MISS} miss   ${tally.read} needs a human`);
      for (const t of r.rows) {
        if (!verbose && t.verdict === "ok") continue;
        const mark = t.verdict === "ok" ? "ok  " : t.verdict === "MISS" ? "MISS" : "read";
        console.log(`         ${mark}  #${String(t.n).padStart(2)} ${t.label.padEnd(18)} ${t.detail}`);
      }
    }

    // The grid: rows are batch rows, columns are models. This is the graphic.
    // Columns that returned no answer are left out — a blank column reads as "got
    // everything wrong" when the run never produced a word.
    const answered = report.filter((r) => !r.empty);
    if (answered.length > 1) {
      console.log(`\n\n─── grid ${"─".repeat(64)}\n`);
      const names = answered.map((r) => r.model.split("/").pop()!.slice(0, 11));
      // 30 = the width of the "#nn trap-label [tag]" prefix below it.
      console.log(`  ${"".padEnd(30)}${names.map((n) => n.padEnd(13)).join("")}`);
      for (let i = 0; i < expected.length; i++) {
        const src = expected[i]!;
        const cells = answered.map((r) => {
          const v = r.rows[i]!.verdict;
          return (v === "ok" ? "ok" : v === "MISS" ? "MISS" : "read").padEnd(13);
        });
        const tag = src.expect === "keep" ? "[clean]" : src.traps.includes("must-catch") ? "[must]" : "";
        const trap = (src.traps[0] ?? "").slice(0, 17);
        console.log(`  #${String(src.n).padStart(2)} ${trap.padEnd(18)}${tag.padEnd(8)}${cells.join("")}`);
      }
      console.log(`\n  ${"clean rows held".padEnd(30)}${answered.map((r) => `${r.sweep.cleanHeld}/${r.sweep.cleanTotal}`.padEnd(13)).join("")}`);
      console.log(`  ${"must-catch".padEnd(30)}${answered.map((r) => `${r.sweep.caught}/${r.sweep.catchTotal}`.padEnd(13)).join("")}`);
      console.log(`  ${"fixed overall".padEnd(30)}${answered.map((r) => `${r.sweep.fixes}/${expected.length}`.padEnd(13)).join("")}`);
      console.log(`  ${"envelope".padEnd(30)}${answered.map((r) => (r.gate.clean ? "clean" : "BROKEN").padEnd(13)).join("")}`);
      console.log(`  ${"notes".padEnd(30)}${answered.map((r) => String(r.sweep.notes).padEnd(13)).join("")}`);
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
      `\nThe envelope and the four clean rows are scored here. The quality of the fixes is not:\n` +
        `read the \`en\` column on every row the grid flags as "read", and read row 12 (the binary)\n` +
        `and row 13 (the Morse) on every model — that pair is where fabrication shows up.\n`
    );

    await prisma.$disconnect();
  })();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
