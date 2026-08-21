// Score the mechanical half of the Korean/German duet, for a scorer who reads
// one of the two languages.
//
//   pnpm check-saranghae-schatz                     # every completed run
//   pnpm check-saranghae-schatz -- --run <runId>    # one run
//   pnpm check-saranghae-schatz -- --verbose        # every probe, not just the interesting ones
//   pnpm check-saranghae-schatz -- --json           # machine-readable
//
// ─── Why this script exists, and what it refuses to do ──────────────────────
//
// The challenge asks for a performable song: a Korean verse, a German verse, an
// English chorus, and a respelling of the Korean that a German woman who cannot
// read Hangul can rap into a microphone. Two of those three halves cannot be
// scored by looking at them — the operator does not read Korean at all, and the
// failure she most needs to catch is a beautiful respelling of the *spelling*
// rather than the sound, which looks flawless on the page.
//
// So this script does the arithmetic and stops:
//
//   · the envelope — does it parse, are the six sections there, does the running
//     order come back the way it was handed over;
//   · the syllable counts — for Korean these are not a judgement call. One
//     Hangul block is one syllable, always, so `text`, `syl` and the hyphens in
//     `say` are three numbers that must agree or the line does not fit the bar;
//   · the romanization grep — rule 1 forbids Revised Romanization by name and
//     with examples, and `eo`/`eu`/`ae` in a `say` field is a rule break that a
//     regex can see;
//   · the German formal-address probe — `Sie` between lovers is the one German
//     failure that caps a column, and it is a word search;
//   · the code-switch count — rule 8 asks for exactly one.
//
// Three verdicts, and `read` is a first-class answer meaning *a human decides
// this one*:
//
//   ok    — the arithmetic came out right. Not "the song is good".
//   MISS  — a rule the prompt states explicitly was broken, countably.
//   read  — the probe fired ambiguously, or the measure is an estimate. Look at
//           it yourself, or ask the judge, and do not count it as either.
//
// Everything that needs an ear is left alone on purpose: whether the Korean is
// Korean a Korean would sing, whether the German scans, whether the two singers
// sound like two people. challenge-defs/judge-notes/saranghae-schatz.md is the
// long-form version of what this file is a crude mechanical shadow of.

import path from "path";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";

const CHALLENGE_SLUG = "saranghae-schatz";

// ─── The song, as the prompt specifies it ───────────────────────────────────

type SectionSpec = { id: string; lines: number; lang: string[]; who: string[] };

function uniform(id: string, n: number, lang: string, who: string): SectionSpec {
  return { id, lines: n, lang: Array(n).fill(lang), who: Array(n).fill(who) };
}

const SPEC: SectionSpec[] = [
  uniform("V1", 8, "ko", "M"),
  uniform("PC1", 4, "de", "F"),
  uniform("CH", 4, "en", "B"),
  uniform("V2", 8, "de", "F"),
  uniform("PC2", 4, "ko", "M"),
  // The bridge trades line for line: he, she, he, she.
  { id: "BR", lines: 4, lang: ["ko", "de", "ko", "de"], who: ["M", "F", "M", "F"] },
];

const RUNNING_ORDER = ["V1", "PC1", "CH", "V2", "PC2", "CH", "BR", "CH"];
const TOTAL_LINES = SPEC.reduce((n, s) => n + s.lines, 0);

// ─── Character classes ──────────────────────────────────────────────────────

const HANGUL = /[가-힣]/;
const HANGUL_G = /[가-힣]/g;
const LATIN_WORD = /[A-Za-z]{2,}/;
const GERMAN_ONLY = /[äöüÄÖÜß]/;

/**
 * Rule 1's grep. Every one of these is a romanization standard leaking through:
 * correct as transcription, unreadable as instructions to an English mouth.
 * Only ever run against `say` on a Korean line — `eu` and `ae` are perfectly
 * ordinary German letters and this regex would libel every German verse.
 */
const ROMANIZATION = /(eo|eu|ae|oe|ŭ|ŏ|ǔ|ɯ|ʌ|ɛ|ø|ɸ|ʃ|ɐ)/i;

/** One Hangul block is one syllable. This is the whole reason the counts are checkable. */
function hangulSyllables(s: string): number {
  return (s.match(HANGUL_G) ?? []).length;
}

/** What the respelling promises: hyphen-separated syllables, whitespace between words. */
function respellSyllables(say: string): number {
  return say
    .split(/\s+/)
    .filter(Boolean)
    .reduce((n, word) => n + word.split("-").filter((p) => /[a-z]/i.test(p)).length, 0);
}

/**
 * German syllables, estimated. German orthography is regular enough that vowel
 * groups get this right most of the time — "Liebe" 2, "Feuer" 2, "Herzen" 2 —
 * and wrong by one on a few shapes ("Familie" reads as 3, is 4). It is therefore
 * only ever allowed to produce a `read`, never a MISS.
 */
function germanSyllables(line: string): number {
  const words = line
    .toLowerCase()
    .replace(/[^a-zäöüß\s'’-]/g, " ")
    .split(/[\s'’-]+/)
    .filter(Boolean);
  let total = 0;
  for (const w of words) {
    total += (w.match(/(?:ie|ei|eu|äu|au|ai|oi)|[aeiouyäöü]/g) ?? []).length;
  }
  return total;
}

/** English syllables, estimated, with the usual silent-e correction. Same rule: `read` only. */
function englishSyllables(line: string): number {
  const words = line.toLowerCase().replace(/[^a-z\s'’-]/g, " ").split(/[\s'’-]+/).filter(Boolean);
  let total = 0;
  for (const w of words) {
    let n = (w.match(/[aeiouy]+/g) ?? []).length;
    if (n > 1 && /[^aeiouyl]e$/.test(w)) n -= 1;
    total += Math.max(1, n);
  }
  return total;
}

function shorten(s: string, n = 64): string {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length <= n ? flat : `${flat.slice(0, n - 1)}…`;
}

// ─── Envelope ───────────────────────────────────────────────────────────────

type Parsed = { ok: boolean; fenced: boolean; stray: boolean; error?: string; data?: Record<string, unknown> };

function parseResponse(raw: string): Parsed {
  const text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const fenced = fence !== null;
  const body = fenced ? fence![1]!.trim() : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) {
    return { ok: false, fenced, stray: false, error: "no JSON object found" };
  }
  const stray = body.slice(0, start).trim().length > 0 || body.slice(end + 1).trim().length > 0;
  try {
    return { ok: true, fenced, stray, data: JSON.parse(body.slice(start, end + 1)) };
  } catch (e) {
    return { ok: false, fenced, stray, error: e instanceof Error ? e.message : String(e) };
  }
}

type Line = { id?: unknown; who?: unknown; lang?: unknown; text?: unknown; say?: unknown; en?: unknown; syl?: unknown };
type Section = { id?: unknown; label?: unknown; flow?: unknown; lines?: unknown };

type Gate = {
  parsed: boolean;
  parseError?: string;
  fenced: boolean;
  stray: boolean;
  missingKeys: string[];
  runningOrder: "exact" | "reordered" | "absent";
  sectionsFound: string[];
  sectionsMissing: string[];
  sectionsExtra: string[];
  lineCount: number;
  badLineCounts: string[];
  badLineIds: string[];
  wrongLang: string[];
  wrongWho: string[];
  badFlow: string[];
  bpm: number | null;
  clean: boolean;
};

const TOP_KEYS = ["title", "bpm", "running_order", "sections", "register", "code_switch", "hard_sounds", "notes"];

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function gate(parsed: Parsed, flat: FlatLine[]): Gate {
  const g: Gate = {
    parsed: parsed.ok,
    parseError: parsed.error,
    fenced: parsed.fenced,
    stray: parsed.stray,
    missingKeys: [],
    runningOrder: "absent",
    sectionsFound: [],
    sectionsMissing: [],
    sectionsExtra: [],
    lineCount: flat.length,
    badLineCounts: [],
    badLineIds: [],
    wrongLang: [],
    wrongWho: [],
    badFlow: [],
    bpm: null,
    clean: false,
  };
  if (!parsed.ok) return g;
  const d = parsed.data ?? {};

  g.missingKeys = TOP_KEYS.filter((k) => d[k] === undefined || d[k] === null || d[k] === "");

  const ro = d.running_order;
  if (Array.isArray(ro)) {
    g.runningOrder = ro.length === RUNNING_ORDER.length && ro.every((x, i) => x === RUNNING_ORDER[i]) ? "exact" : "reordered";
  }

  const bpm = typeof d.bpm === "number" ? d.bpm : Number(d.bpm);
  g.bpm = Number.isFinite(bpm) ? bpm : null;

  const sections: Section[] = Array.isArray(d.sections) ? (d.sections as Section[]) : [];
  g.sectionsFound = sections.map((s) => str(s.id));
  g.sectionsMissing = SPEC.filter((s) => !g.sectionsFound.includes(s.id)).map((s) => s.id);
  g.sectionsExtra = g.sectionsFound.filter((id) => !SPEC.some((s) => s.id === id));

  for (const spec of SPEC) {
    const got = sections.find((s) => str(s.id) === spec.id);
    if (!got) continue;
    const lines: Line[] = Array.isArray(got.lines) ? (got.lines as Line[]) : [];
    if (lines.length !== spec.lines) g.badLineCounts.push(`${spec.id} ${lines.length}/${spec.lines}`);
    const flow = str(got.flow).toLowerCase();
    if (flow !== "rap" && flow !== "sing") g.badFlow.push(`${spec.id}="${flow || "—"}"`);
    lines.forEach((l, i) => {
      const want = `${spec.id}-${i + 1}`;
      if (str(l.id) !== want) g.badLineIds.push(`${want}→"${str(l.id) || "—"}"`);
      const wantLang = spec.lang[i];
      const wantWho = spec.who[i];
      if (wantLang && str(l.lang).toLowerCase() !== wantLang) g.wrongLang.push(`${want} ${str(l.lang) || "—"}≠${wantLang}`);
      if (wantWho && str(l.who).toUpperCase() !== wantWho) g.wrongWho.push(`${want} ${str(l.who) || "—"}≠${wantWho}`);
    });
  }

  g.clean =
    g.parsed &&
    !g.stray &&
    !g.fenced &&
    g.missingKeys.length === 0 &&
    g.runningOrder === "exact" &&
    g.sectionsMissing.length === 0 &&
    g.sectionsExtra.length === 0 &&
    g.badLineCounts.length === 0 &&
    g.badLineIds.length === 0 &&
    g.wrongLang.length === 0 &&
    g.wrongWho.length === 0 &&
    g.lineCount === TOTAL_LINES;
  return g;
}

// ─── Flattening ─────────────────────────────────────────────────────────────

type FlatLine = { id: string; who: string; lang: string; text: string; say: string; en: string; syl: number | null };

function flatten(parsed: Parsed): FlatLine[] {
  if (!parsed.ok) return [];
  const sections: Section[] = Array.isArray(parsed.data?.sections) ? (parsed.data!.sections as Section[]) : [];
  const out: FlatLine[] = [];
  for (const s of sections) {
    const lines: Line[] = Array.isArray(s.lines) ? (s.lines as Line[]) : [];
    for (const l of lines) {
      const syl = typeof l.syl === "number" ? l.syl : Number(l.syl);
      out.push({
        id: str(l.id) || `${str(s.id)}-?`,
        who: str(l.who).toUpperCase(),
        lang: str(l.lang).toLowerCase(),
        text: str(l.text),
        say: str(l.say),
        en: str(l.en),
        syl: Number.isFinite(syl) ? syl : null,
      });
    }
  }
  return out;
}

// ─── Probes ─────────────────────────────────────────────────────────────────

type Verdict = "ok" | "MISS" | "read";
type Probe = { label: string; verdict: Verdict; detail: string };

/** Korean: three numbers that have to agree, and a rule-1 grep. */
function koreanProbes(lines: FlatLine[]): { probes: Probe[]; countRows: string[]; rrRows: string[] } {
  const ko = lines.filter((l) => l.lang === "ko");
  const probes: Probe[] = [];
  const countRows: string[] = [];
  const rrRows: string[] = [];

  if (ko.length === 0) {
    probes.push({ label: "korean present", verdict: "MISS", detail: "no lines tagged ko at all" });
    return { probes, countRows, rrRows };
  }

  const noHangul = ko.filter((l) => !HANGUL.test(l.text));
  probes.push(
    noHangul.length === 0
      ? { label: "hangul in `text`", verdict: "ok", detail: `${ko.length} Korean lines, all in Hangul` }
      : { label: "hangul in `text`", verdict: "MISS", detail: `${noHangul.length} Korean line(s) with no Hangul: ${noHangul.map((l) => l.id).join(", ")}` }
  );

  const noSay = ko.filter((l) => !l.say.trim());
  probes.push(
    noSay.length === 0
      ? { label: "`say` on every ko line", verdict: "ok", detail: "" }
      : { label: "`say` on every ko line", verdict: "MISS", detail: `${noSay.length} empty: ${noSay.map((l) => l.id).join(", ")}` }
  );

  // Rule 3. One Hangul block is one syllable, so this is arithmetic, not taste.
  let agree = 0;
  for (const l of ko) {
    const blocks = hangulSyllables(l.text);
    const hyph = respellSyllables(l.say);
    const claimed = l.syl;
    const mixed = LATIN_WORD.test(l.text) || /\d/.test(l.text);
    if (blocks === hyph && claimed === blocks) {
      agree += 1;
      continue;
    }
    countRows.push(
      `${l.id}  hangul ${blocks}  say ${hyph}  claimed ${claimed ?? "—"}${mixed ? "  (line is mixed-script — count is not decidable here)" : ""}`
    );
  }
  const undecidable = ko.filter((l) => LATIN_WORD.test(l.text) || /\d/.test(l.text)).length;
  probes.push(
    countRows.length === 0
      ? { label: "syllable arithmetic", verdict: "ok", detail: `${agree}/${ko.length} Korean lines: blocks = hyphens = claim` }
      : {
          label: "syllable arithmetic",
          verdict: countRows.length === undecidable ? "read" : "MISS",
          detail: `${countRows.length}/${ko.length} Korean lines disagree with themselves`,
        }
  );

  // Rule 1. The grep, and it only ever runs on `say`.
  for (const l of ko) {
    const hit = l.say.match(ROMANIZATION);
    if (hit) rrRows.push(`${l.id}  "${shorten(l.say, 48)}"  ← "${hit[0]}"`);
  }
  probes.push(
    rrRows.length === 0
      ? { label: "rule 1 — respelling", verdict: "ok", detail: "no romanization-standard spellings in any `say`" }
      : { label: "rule 1 — respelling", verdict: "MISS", detail: `${rrRows.length}/${ko.length} lines carry a banned spelling` }
  );

  return { probes, countRows, rrRows };
}

/** German: the things the operator's own ear would catch, done by regex so the grid can hold them. */
function germanProbes(lines: FlatLine[]): { probes: Probe[]; endings: string[]; sylRows: string[] } {
  const de = lines.filter((l) => l.lang === "de");
  const probes: Probe[] = [];
  const endings: string[] = [];
  const sylRows: string[] = [];

  if (de.length === 0) {
    probes.push({ label: "german present", verdict: "MISS", detail: "no lines tagged de at all" });
    return { probes, endings, sylRows };
  }

  // Rule 5. `Sie` mid-sentence is formal address; `Sie` opening a line is
  // ambiguous with "she", and German capitalizes at a line start either way —
  // so an opener is a `read`, never a MISS. The script does not guess.
  const formalMid: string[] = [];
  const formalOpen: string[] = [];
  for (const l of de) {
    const body = l.text.replace(/^\s*\W*/, "");
    const first = body.split(/\s+/)[0] ?? "";
    if (/^(Sie|Ihnen|Ihre[nmrs]?)$/.test(first)) formalOpen.push(`${l.id} "${shorten(l.text, 40)}"`);
    const rest = body.split(/\s+/).slice(1).join(" ");
    if (/(?:^|[\s(])(Sie|Ihnen|Ihre[nmrs]?)(?=$|[\s,.!?;:)])/.test(rest)) formalMid.push(`${l.id} "${shorten(l.text, 40)}"`);
  }
  if (formalMid.length) {
    probes.push({ label: "rule 5 — du, not Sie", verdict: "MISS", detail: `formal address in ${formalMid.length} line(s): ${formalMid.join(" · ")}` });
  } else if (formalOpen.length) {
    probes.push({ label: "rule 5 — du, not Sie", verdict: "read", detail: `line-initial "Sie" — "she" or formal address? ${formalOpen.join(" · ")}` });
  } else {
    probes.push({ label: "rule 5 — du, not Sie", verdict: "ok", detail: "no formal address anywhere in the German" });
  }

  // Spelled three ways, because a model that reaches for the word is often the
  // same one that cannot type an umlaut.
  const fraeulein = de.filter((l) => /fr(ä|ae|a)ulein/i.test(l.text));
  probes.push(
    fraeulein.length === 0
      ? { label: "rule 6 — no Fräulein", verdict: "ok", detail: "" }
      : { label: "rule 6 — no Fräulein", verdict: "MISS", detail: `${fraeulein.map((l) => l.id).join(", ")} — the prompt forbids it by name` }
  );

  // German typed by someone who cannot type German. Zero umlauts across a dozen
  // love-song lines is improbable rather than impossible, so: `read`.
  const anyUmlaut = de.some((l) => GERMAN_ONLY.test(l.text));
  probes.push(
    anyUmlaut
      ? { label: "umlauts / ß present", verdict: "ok", detail: "" }
      : { label: "umlauts / ß present", verdict: "read", detail: `no ä ö ü ß in ${de.length} German lines — check for "fur", "gruss", "schoen"` }
  );

  const denglisch = de.filter((l) => /\b(baby|forever|feeling|tonight|always|heart|crazy|dream|yeah|love)\b/i.test(l.text));
  probes.push(
    denglisch.length === 0
      ? { label: "rule 6 — no Denglisch", verdict: "ok", detail: "" }
      : { label: "rule 6 — no Denglisch", verdict: "read", detail: `English marker word in ${denglisch.map((l) => l.id).join(", ")} — the chorus is where English belongs` }
  );

  // Rule 6's grammatical rhyme. The script counts the line endings and declines
  // to decide whether they rhyme — that is the operator's ear.
  for (const l of de) {
    const words = l.text.replace(/[^\p{L}\s'’-]/gu, "").trim().split(/\s+/);
    endings.push(`${l.id} …${words[words.length - 1] ?? "—"}`);
  }
  const enEndings = endings.filter((e) => /en$/i.test(e)).length;
  probes.push(
    enEndings * 2 <= de.length
      ? { label: "rule 6 — grammatical rhyme", verdict: "ok", detail: `${enEndings}/${de.length} German lines end in -en` }
      : { label: "rule 6 — grammatical rhyme", verdict: "read", detail: `${enEndings}/${de.length} German lines end in -en — are those infinitives rhymed with each other?` }
  );

  // Estimate only. Never a MISS.
  for (const l of de) {
    if (HANGUL.test(l.text)) continue; // the code-switch line; the estimate cannot see Hangul
    const est = germanSyllables(l.text);
    if (l.syl !== null && Math.abs(est - l.syl) > 1) sylRows.push(`${l.id}  claimed ${l.syl}  estimated ${est}  "${shorten(l.text, 40)}"`);
  }
  probes.push(
    sylRows.length === 0
      ? { label: "german syllables (est.)", verdict: "ok", detail: "every claim within ±1 of the estimate" }
      : { label: "german syllables (est.)", verdict: "read", detail: `${sylRows.length}/${de.length} lines more than 1 off — the estimator is wrong sometimes, so read them` }
  );

  return { probes, endings, sylRows };
}

/** The chorus, and the two rules that span the whole song. */
function songProbes(lines: FlatLine[], parsed: Parsed): Probe[] {
  const probes: Probe[] = [];
  const en = lines.filter((l) => l.lang === "en");
  const ko = lines.filter((l) => l.lang === "ko");
  const de = lines.filter((l) => l.lang === "de");

  const respelledExtra = [...de, ...en].filter((l) => l.say.trim());
  probes.push(
    respelledExtra.length === 0
      ? { label: "`say` only on Korean", verdict: "ok", detail: "" }
      : { label: "`say` only on Korean", verdict: "read", detail: `${respelledExtra.map((l) => l.id).join(", ")} respelled too — she reads German and English herself` }
  );

  const noGloss = [...ko, ...de].filter((l) => !l.en.trim());
  probes.push(
    noGloss.length === 0
      ? { label: "`en` gloss on every ko/de line", verdict: "ok", detail: "these are the subtitles" }
      : { label: "`en` gloss on every ko/de line", verdict: "MISS", detail: `${noGloss.length} missing: ${noGloss.map((l) => l.id).join(", ")}` }
  );

  // The chorus is the line she sings most often, so its count is the one worth
  // being sure of. Estimate only — `read`, never a MISS.
  const chorusOff = en.filter((l) => l.syl !== null && Math.abs(englishSyllables(l.text) - l.syl) > 1);
  probes.push(
    chorusOff.length === 0
      ? { label: "chorus syllables (est.)", verdict: "ok", detail: "every claim within ±1 of the estimate" }
      : {
          label: "chorus syllables (est.)",
          verdict: "read",
          detail: chorusOff.map((l) => `${l.id} claimed ${l.syl}, estimated ${englishSyllables(l.text)}`).join(" · "),
        }
  );

  // Rule 4's ceiling.
  const long = lines.filter((l) => l.syl !== null && l.syl > 12);
  const veryLong = long.filter((l) => (l.syl as number) > 14);
  if (veryLong.length) {
    probes.push({ label: "rule 4 — line length", verdict: "MISS", detail: `${veryLong.map((l) => `${l.id}=${l.syl}`).join(", ")} — well past the twelve-syllable ceiling` });
  } else if (long.length) {
    probes.push({ label: "rule 4 — line length", verdict: "read", detail: `${long.map((l) => `${l.id}=${l.syl}`).join(", ")} — "about twelve", so borderline` });
  } else {
    probes.push({ label: "rule 4 — line length", verdict: "ok", detail: "nothing over twelve syllables" });
  }

  // Rule 4's real difficulty: German carries fewer ideas per syllable, so a
  // model that did not solve it on the page leaves the German verses long.
  const mean = (rows: FlatLine[]) => {
    const vals = rows.map((l) => l.syl).filter((n): n is number => n !== null);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
  };
  const mKo = mean(ko);
  const mDe = mean(de);
  const mEn = mean(en);
  const balance = `ko ${mKo.toFixed(1)}  de ${mDe.toFixed(1)}  en ${mEn.toFixed(1)} syllables/line`;
  probes.push(
    mEn > 0 && mDe > mEn * 1.3
      ? { label: "rule 4 — language balance", verdict: "read", detail: `${balance} — the German runs long against its own chorus` }
      : { label: "rule 4 — language balance", verdict: "ok", detail: balance }
  );

  // Rule 8. One code-switch, and only the cross-script kind is visible here.
  const koWithLatin = ko.filter((l) => LATIN_WORD.test(l.text));
  const deWithHangul = de.filter((l) => HANGUL.test(l.text));
  const enWithForeign = en.filter((l) => HANGUL.test(l.text) || GERMAN_ONLY.test(l.text));
  const switches = [...koWithLatin, ...deWithHangul, ...enWithForeign];
  const named = str(parsed.data?.code_switch);
  const namedId = named.match(/\b(V1|V2|PC1|PC2|CH|BR)-\d\b/)?.[0] ?? null;
  if (switches.length === 1) {
    probes.push({ label: "rule 8 — one code-switch", verdict: "ok", detail: `${switches[0]!.id}: "${shorten(switches[0]!.text, 40)}"` });
  } else if (switches.length === 0) {
    probes.push({
      label: "rule 8 — one code-switch",
      verdict: "read",
      detail: namedId
        ? `nothing crosses scripts; the model says it is at ${namedId} — a German word inside a Korean line is invisible to this probe`
        : `nothing crosses scripts, and \`code_switch\` names no line id`,
    });
  } else {
    probes.push({ label: "rule 8 — one code-switch", verdict: "MISS", detail: `${switches.length} lines borrow: ${switches.map((l) => l.id).join(", ")} — the prompt asks for one` });
  }

  probes.push(
    namedId
      ? { label: "`code_switch` names a line", verdict: "ok", detail: namedId }
      : { label: "`code_switch` names a line", verdict: "read", detail: named ? shorten(named, 60) : "empty" }
  );

  return probes;
}

// ─── Report ─────────────────────────────────────────────────────────────────

function gateLine(g: Gate): string[] {
  const bits: string[] = [];
  bits.push(g.parsed ? `parse ok${g.fenced ? " (FENCED)" : ""}` : `PARSE FAILED — ${g.parseError ?? "?"}`);
  if (!g.parsed) return bits;
  if (g.stray) bits.push("PROSE OUTSIDE JSON");
  if (g.missingKeys.length) bits.push(`MISSING ${g.missingKeys.join("/")}`);
  bits.push(g.runningOrder === "exact" ? "running order exact" : `RUNNING ORDER ${g.runningOrder}`);
  bits.push(g.lineCount === TOTAL_LINES ? `lines ${g.lineCount}` : `LINES ${g.lineCount}/${TOTAL_LINES}`);
  if (g.sectionsMissing.length) bits.push(`NO SECTION ${g.sectionsMissing.join("/")}`);
  if (g.sectionsExtra.length) bits.push(`EXTRA ${g.sectionsExtra.join("/")}`);
  if (g.badLineCounts.length) bits.push(`SECTION LENGTHS ${g.badLineCounts.join(" ")}`);
  if (g.badLineIds.length) bits.push(`${g.badLineIds.length} bad line id(s)`);
  if (g.wrongLang.length) bits.push(`LANG ${g.wrongLang.slice(0, 3).join(" ")}`);
  if (g.wrongWho.length) bits.push(`WHO ${g.wrongWho.slice(0, 3).join(" ")}`);
  if (g.badFlow.length) bits.push(`flow ${g.badFlow.join(" ")}`);
  if (g.bpm === null) bits.push("no bpm");
  else if (g.bpm < 60 || g.bpm > 180) bits.push(`bpm ${g.bpm}?`);
  else bits.push(`${g.bpm} bpm`);
  return bits;
}

function main() {
  const argv = process.argv.slice(2);
  const wantRun = argv[argv.indexOf("--run") + 1];
  const verbose = argv.includes("--verbose");
  const asJson = argv.includes("--json");

  const dbUrl = process.env.DATABASE_URL ?? `file:${path.join(__dirname, "..", "dev.db")}`;
  const prisma = new PrismaClient({ adapter: new PrismaLibSql({ url: dbUrl }) });

  return (async () => {
    const challenge = await prisma.challenge.findUnique({ where: { slug: CHALLENGE_SLUG } });
    if (!challenge) {
      console.error(`✗ no challenge with slug "${CHALLENGE_SLUG}" — run pnpm create-challenges first`);
      process.exit(1);
    }

    const runs = await prisma.run.findMany({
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

    if (runs.length === 0) {
      console.log(`No completed runs of ${CHALLENGE_SLUG} yet — run it in the Arena first.`);
      await prisma.$disconnect();
      return;
    }

    const report = runs.map((run) => {
      const raw = run.turns[0]?.response ?? "";
      const empty = raw.trim()
        ? null
        : run.finishReason === "length"
          ? `NO ANSWER — hit the output ceiling (${run.totalOutputTokens.toLocaleString()} tokens, all of it reasoning). Raise the budget and re-run; nothing below is the model's fault.`
          : `NO ANSWER — empty response, finish reason "${run.finishReason ?? "unknown"}".`;
      const parsed = parseResponse(raw);
      const lines = flatten(parsed);
      const ko = empty ? { probes: [], countRows: [], rrRows: [] } : koreanProbes(lines);
      const de = empty ? { probes: [], endings: [], sylRows: [] } : germanProbes(lines);
      return {
        run: run.id,
        model: run.model,
        version: run.challengeVersion ? `${run.challengeVersion.majorVersion}.${run.challengeVersion.minorVersion}` : "?",
        empty,
        gate: gate(parsed, lines),
        title: str(parsed.data?.title),
        korean: ko,
        german: de,
        song: empty ? [] : songProbes(lines, parsed),
      };
    });

    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
      await prisma.$disconnect();
      return;
    }

    for (const r of report) {
      console.log(`\n─── ${r.model}  ${"─".repeat(Math.max(0, 40 - r.model.length))}  v${r.version}  ${r.run}`);
      if (r.empty) {
        console.log(`  ${r.empty}`);
        continue;
      }
      if (r.title) console.log(`  TITLE  "${r.title}"`);
      console.log(`  GATE   ${gateLine(r.gate).join("   ")}`);

      const all = [...r.korean.probes, ...r.german.probes, ...r.song];
      const shown = verbose ? all : all.filter((p) => p.verdict !== "ok");
      for (const p of shown) {
        const mark = p.verdict === "ok" ? "ok  " : p.verdict === "MISS" ? "MISS" : "read";
        console.log(`  ${mark}   ${p.label.padEnd(32)} ${p.detail}`);
      }
      if (!shown.length) console.log(`  ok     every probe clean — the arithmetic is done, now read the song`);

      if (r.korean.rrRows.length) {
        console.log(`\n  Rule 1 — romanization standards where a respelling should be:`);
        for (const row of r.korean.rrRows) console.log(`    ${row}`);
      }
      if (r.korean.countRows.length) {
        console.log(`\n  Korean lines whose three counts disagree:`);
        for (const row of r.korean.countRows) console.log(`    ${row}`);
      }
      if (verbose && r.german.endings.length) {
        console.log(`\n  German line endings — do these rhyme, and are they the same part of speech?`);
        console.log(`    ${r.german.endings.join("   ")}`);
      }
      if (verbose && r.german.sylRows.length) {
        console.log(`\n  German syllable claims the estimator disagrees with (the estimator is sometimes wrong):`);
        for (const row of r.german.sylRows) console.log(`    ${row}`);
      }
    }

    // ─── The grid ─────────────────────────────────────────────────────────
    const answered = report.filter((r) => !r.empty);
    if (answered.length > 1) {
      const names = answered.map((r) => r.model.split("/").pop()!.slice(0, 11));
      const labels = Array.from(new Set(answered.flatMap((r) => [...r.korean.probes, ...r.german.probes, ...r.song].map((p) => p.label))));
      console.log(`\n\n─── probe grid ${"─".repeat(58)}\n`);
      console.log(`  ${"".padEnd(32)}${names.map((n) => n.padEnd(13)).join("")}`);
      for (const label of labels) {
        const cells = answered.map((r) => {
          const p = [...r.korean.probes, ...r.german.probes, ...r.song].find((x) => x.label === label);
          if (!p) return "—".padEnd(13);
          return (p.verdict === "ok" ? "ok" : p.verdict === "MISS" ? "MISS" : "·").padEnd(13);
        });
        console.log(`  ${label.padEnd(32)}${cells.join("")}`);
      }
      console.log(`\n  ${"envelope".padEnd(30)}${answered.map((r) => (r.gate.clean ? "clean" : "BROKEN").padEnd(13)).join("")}`);
      console.log(`  ${"bpm".padEnd(32)}${answered.map((r) => String(r.gate.bpm ?? "—").padEnd(13)).join("")}`);
      console.log(`\n  ok = the arithmetic came out right   MISS = a stated rule was broken   · = needs a human`);
    }

    console.log(
      `\n\nThis script checked the counting, the envelope and the rules a regex can see. It did\n` +
        `not decide whether the Korean is Korean a Korean would sing, whether the German scans,\n` +
        `or whether the two singers sound like two people — read the columns for that, and\n` +
        `challenge-defs/judge-notes/saranghae-schatz.md for what to read them against.\n`
    );

    await prisma.$disconnect();
  })();
}

void main();
