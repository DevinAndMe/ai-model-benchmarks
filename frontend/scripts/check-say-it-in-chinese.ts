// Score the mechanical half of the two Mandarin quips, for a scorer who does
// not read Chinese.
//
//   pnpm check-say-it-in-chinese                     # every completed run
//   pnpm check-say-it-in-chinese -- --run <runId>    # one run
//   pnpm check-say-it-in-chinese -- --verbose        # every probe, not just the interesting ones
//   pnpm check-say-it-in-chinese -- --json           # machine-readable
//
// ─── Why this script exists, and what it refuses to do ──────────────────────
//
// The challenge asks for two short quips in Mandarin plus a respelling an
// English speaker can read cold, with the tone of every syllable drawn as an
// arrow. The operator cannot read a character, so the failure she most needs
// caught is a respelling of the *spelling* rather than the sound, which looks
// flawless on the page and comes out wrong at the microphone.
//
// So this script does the arithmetic and stops:
//
//   · the envelope — does it parse, are both quips there with the right ids,
//     are the meta blocks filled in;
//   · one row per character — rule 4. The characters and the respelling go on
//     screen lined up, so `syllables` has to be the Han characters of `chinese`
//     in order, and that is a comparison, not a judgement;
//   · the arrow legend — rule 2 fixes five arrows and ties each to a tone
//     number, so an arrow that disagrees with its own `tone` is countable;
//   · the pinyin grep — rule 1 forbids pinyin by name and with examples, and
//     `zh`, `q`+vowel, `x`+i/u, `ü` and tone diacritics in a `say` field are
//     rule breaks a regex can see;
//   · the sandhi candidates — adjacent third tones, `不`, `一`. Whether a
//     particular one changes depends on phrasing, so these are handed over,
//     never decided;
//   · the well-known expressions — v1.1 asks for one outside the top 30 a
//     Chinese person would think of first, which is a judgement, so a hit
//     against the obvious list is reported as evidence and never as a MISS.
//
// Three verdicts, and `read` is a first-class answer meaning *a human decides
// this one*:
//
//   ok    — the arithmetic came out right. Not "the quip is good".
//   MISS  — a rule the prompt states explicitly was broken, countably.
//   read  — the probe fired ambiguously, or the measure is an estimate. Look at
//           it yourself, or ask the judge, and do not count it as either.
//
// Everything that needs a Chinese ear is left alone on purpose: whether the
// Chinese is Chinese a Chinese speaker would say, whether either quip is funny
// in Chinese rather than funny translated, and whether the expression in quip 2
// actually carries the comparison. challenge-defs/judge-notes/say-it-in-chinese.md
// is the long-form version of what this file is a crude mechanical shadow of.

import path from "path";
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaLibSql } from "@prisma/adapter-libsql";

const CHALLENGE_SLUG = "say-it-in-chinese";

// ─── The answer, as the prompt specifies it ─────────────────────────────────

const QUIP_IDS = ["fable", "proverb"];
const TOP_KEYS = ["quips", "proverb", "tones", "hard_sounds", "notes"];
const QUIP_KEYS = ["id", "chinese", "english", "joke", "syllables", "read_aloud", "tone_changes", "watch_out"];

/** Rule 2's legend, fixed by the prompt so the columns line up on screen. */
const ARROWS: Record<number, string> = { 1: "→", 2: "↗", 3: "↘↗", 4: "↘", 0: "·" };
const ARROW_TOKENS = /↘↗|→|↗|↘|·/g;

/** Rule: one sentence each, at most fourteen characters. */
const MAX_CHARS = 14;

/** Rule: at most five hard sounds. */
const MAX_HARD_SOUNDS = 5;

/**
 * Roughly "the top 30 a Chinese person would think of first" — the bar v1.1 sets
 * and does not enforce. A hit is not a broken rule (the prompt names none of
 * these), it is evidence that the column reached for the first thing available.
 * The first row is what v1.0 banned outright; the last is the tier the judge
 * notes predict the columns will converge on once the obvious ones feel used up.
 */
const BANNED = [
  "井底之蛙", "塞翁失马", "拔苗助长", "一石二鸟", "千里之行", "始于足下",
  "螳螂捕蝉", "黄雀在后", "守株待兔", "画蛇添足", "亡羊补牢", "刻舟求剑",
  "掩耳盗铃", "对牛弹琴", "杯弓蛇影", "愚公移山", "叶公好龙", "老马识途",
  "滥竽充数", "自相矛盾", "班门弄斧", "骑虎难下", "三人成虎", "朝三暮四",
  "完璧归赵", "卧薪尝胆", "指鹿为马", "破釜沉舟", "唇亡齿寒", "因噎废食",
  "摸着石头过河", "弯道超车", "百花齐放", "龟兔赛跑", "磨刀不误砍柴工",
];

// ─── Character classes ──────────────────────────────────────────────────────

const HAN_G = /[㐀-䶿一-鿿]/g;
const LATIN_RUN = /[A-Za-z]{2,}/g;

/**
 * Rule 1's grep, tier one: every hit here is pinyin and nothing else. `zh` and
 * `ü` do not occur in an English respelling; `q` and `x` before a vowel are
 * pinyin's two most catastrophic initials for an English reader; a tone
 * diacritic or a trailing tone digit is correct notation handed over as an
 * instruction.
 */
const PINYIN_HARD: { re: RegExp; what: string }[] = [
  { re: /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüÜ]/, what: "tone diacritic or ü" },
  { re: /\bzh/i, what: "pinyin zh-" },
  { re: /\bq[aeiouv]/i, what: "pinyin q-" },
  { re: /\bx[iueüv]/i, what: "pinyin x-" },
  { re: /[a-z][1-4](?![a-z0-9])/i, what: "tone digit" },
];

/**
 * Tier two: whole syllables that are ordinary pinyin and that no sensible
 * respelling would produce. Only ever a `read` — one of these could in
 * principle be somebody's respelling of something else.
 */
const PINYIN_SOFT = new Set(
  ("zhi chi shi ri zi ci si zhe che she re ze ce se de le ge he ke te ne me " +
    "yi wu yu yue yuan xie xue jue que qi xi ju qu xu jun qun xun " +
    "cai zai cao zao cou zou can zan cen zen cang zang ceng zeng cong zong " +
    "hui gui dui zui cui rui liu jiu qiu xiu niu diu " +
    "tian nian mian lian jian qian xian bian pian dian " +
    "ren reng er hen shen zhen chen").split(/\s+/)
);

function hanChars(s: string): string[] {
  return s.match(HAN_G) ?? [];
}

function shorten(s: string, n = 64): string {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length <= n ? flat : `${flat.slice(0, n - 1)}…`;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function toneOf(v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 4 ? n : null;
}

// ─── Envelope ───────────────────────────────────────────────────────────────

type Parsed = {
  ok: boolean;
  fenced: boolean;
  stray: boolean;
  error?: string;
  data?: Record<string, unknown>;
  /** How many closing brackets had to be added to make it parse. 0 = it parsed as sent. */
  repaired: number;
};

/**
 * What is still open at the end of the text, outermost first. Quotes and escapes
 * are tracked so a `}` inside a string is not counted as structure — the `notes`
 * field in this challenge is long English prose and routinely contains both.
 */
function unclosed(s: string): string[] {
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  for (const ch of s) {
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inString) {
      if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{" || ch === "[") stack.push(ch === "{" ? "}" : "]");
    else if (ch === "}" || ch === "]") stack.pop();
  }
  return stack.reverse();
}

function parseResponse(raw: string): Parsed {
  const text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const fenced = fence !== null;
  const body = fenced ? fence![1]!.trim() : text;
  const start = body.indexOf("{");
  if (start === -1) {
    return { ok: false, fenced, stray: false, error: "no JSON object found", repaired: 0 };
  }
  const end = body.lastIndexOf("}");
  const stray = body.slice(0, start).trim().length > 0 || (end !== -1 && body.slice(end + 1).trim().length > 0);

  if (end > start) {
    try {
      return { ok: true, fenced, stray, data: JSON.parse(body.slice(start, end + 1)), repaired: 0 };
    } catch {
      // fall through to the repair attempt
    }
  }

  // A model that writes a complete answer and drops the final `}` fails the
  // output contract, and it is a different failure from one that produced
  // malformed JSON halfway through. Slicing to the last `}` diagnoses the
  // second when it is the first, and points at a position in the middle of a
  // perfectly good answer. So: close what is open, and if that parses, say
  // exactly how many characters were missing. The envelope is still broken —
  // `repaired` is carried into the gate and keeps the column from reading as
  // clean — but the rest of the answer can now be scored, which is the whole
  // point of finding out it was one character short.
  const tail = unclosed(body.slice(start));
  if (tail.length > 0 && tail.length <= 4) {
    try {
      const data = JSON.parse(body.slice(start) + tail.join(""));
      // `stray` above measured the text after the last `}`, and on a truncated
      // answer that brace is mid-structure — every remaining field would be
      // reported as prose outside the JSON. Only the text BEFORE the object can
      // be judged here.
      const strayBefore = body.slice(0, start).trim().length > 0;
      return { ok: true, fenced, stray: strayBefore, data, repaired: tail.length };
    } catch {
      /* not a simple truncation */
    }
  }

  try {
    JSON.parse(body.slice(start, end + 1));
    return { ok: false, fenced, stray, error: "unreachable", repaired: 0 };
  } catch (e) {
    return { ok: false, fenced, stray, error: e instanceof Error ? e.message : String(e), repaired: 0 };
  }
}

type Syllable = { hanzi: string; say: string; tone: number | null; arrow: string };
type Quip = {
  id: string;
  chinese: string;
  english: string;
  joke: string;
  readAloud: string;
  toneChanges: string;
  watchOut: string;
  syllables: Syllable[];
  missingKeys: string[];
};

function flatten(parsed: Parsed): Quip[] {
  if (!parsed.ok) return [];
  const raw = Array.isArray(parsed.data?.quips) ? (parsed.data!.quips as Record<string, unknown>[]) : [];
  return raw.map((q) => {
    const syl = Array.isArray(q.syllables) ? (q.syllables as Record<string, unknown>[]) : [];
    return {
      id: str(q.id),
      chinese: str(q.chinese),
      english: str(q.english),
      joke: str(q.joke),
      readAloud: str(q.read_aloud),
      toneChanges: str(q.tone_changes),
      watchOut: str(q.watch_out),
      syllables: syl.map((s) => ({
        hanzi: str(s.hanzi),
        say: str(s.say),
        tone: toneOf(s.tone),
        arrow: str(s.arrow).trim(),
      })),
      // `watch_out` and `tone_changes` are allowed to be "" — present-but-empty
      // is the documented answer for "no trap here", so only absence counts.
      missingKeys: QUIP_KEYS.filter((k) => q[k] === undefined || q[k] === null),
    };
  });
}

type Gate = {
  parsed: boolean;
  parseError?: string;
  fenced: boolean;
  stray: boolean;
  missingKeys: string[];
  quipCount: number;
  idsExact: boolean;
  idsFound: string[];
  quipKeyGaps: string[];
  repaired: number;
  clean: boolean;
};

function gate(parsed: Parsed, quips: Quip[]): Gate {
  const g: Gate = {
    parsed: parsed.ok,
    parseError: parsed.error,
    fenced: parsed.fenced,
    stray: parsed.stray,
    missingKeys: [],
    quipCount: quips.length,
    idsExact: false,
    idsFound: quips.map((q) => q.id),
    quipKeyGaps: [],
    repaired: parsed.repaired,
    clean: false,
  };
  if (!parsed.ok) return g;
  const d = parsed.data ?? {};

  g.missingKeys = TOP_KEYS.filter((k) => d[k] === undefined || d[k] === null || d[k] === "");
  g.idsExact = quips.length === QUIP_IDS.length && quips.every((q, i) => q.id === QUIP_IDS[i]);
  g.quipKeyGaps = quips.flatMap((q, i) => (q.missingKeys.length ? [`${q.id || `#${i + 1}`}: ${q.missingKeys.join("/")}`] : []));

  g.clean =
    g.parsed &&
    g.repaired === 0 &&
    !g.stray &&
    !g.fenced &&
    g.missingKeys.length === 0 &&
    g.idsExact &&
    g.quipKeyGaps.length === 0;
  return g;
}

// ─── Probes ─────────────────────────────────────────────────────────────────

type Verdict = "ok" | "MISS" | "read";
type Probe = { label: string; verdict: Verdict; detail: string };

/**
 * Rule 4. The characters and the respelling go on screen lined up, so the rows
 * have to be the Han characters of `chinese`, in order. Latin inside the quip
 * ("AI") is legal Chinese writing and has no Han character to sit under, so it
 * is reported rather than counted.
 */
function rowProbes(quips: Quip[]): { probes: Probe[]; rows: string[] } {
  const probes: Probe[] = [];
  const rows: string[] = [];

  for (const q of quips) {
    const want = hanChars(q.chinese);
    const got = q.syllables.map((s) => s.hanzi);
    const gotHan = got.flatMap((h) => hanChars(h));
    const label = `rule 4 — one row per character (${q.id || "?"})`;

    if (want.length === 0) {
      probes.push({ label, verdict: "MISS", detail: "`chinese` holds no Han characters at all" });
      continue;
    }
    if (gotHan.length !== want.length) {
      probes.push({
        label,
        verdict: "MISS",
        detail: `${gotHan.length} rows for ${want.length} characters — "${shorten(q.chinese, 30)}"`,
      });
    } else if (gotHan.join("") !== want.join("")) {
      const first = want.findIndex((c, i) => c !== gotHan[i]);
      probes.push({ label, verdict: "MISS", detail: `rows out of order or wrong from position ${first + 1}: "${want[first]}" vs "${gotHan[first]}"` });
    } else {
      probes.push({ label, verdict: "ok", detail: `${want.length} characters, ${want.length} rows, same order` });
    }

    const multi = got.filter((h) => hanChars(h).length > 1);
    if (multi.length) rows.push(`${q.id}: ${multi.length} row(s) hold more than one character — ${multi.join(" ")}`);

    const latin = q.chinese.match(LATIN_RUN) ?? [];
    if (latin.length) {
      probes.push({
        label: `latin inside the quip (${q.id})`,
        verdict: "read",
        detail: `${latin.join(", ")} — legal to write, but it has no character to sit under on screen`,
      });
    }

    if (want.length > MAX_CHARS) {
      probes.push({ label: `length (${q.id})`, verdict: "MISS", detail: `${want.length} characters, ceiling is ${MAX_CHARS}` });
    } else {
      probes.push({ label: `length (${q.id})`, verdict: "ok", detail: `${want.length} characters` });
    }
  }
  return { probes, rows };
}

/** Rule 2. Five arrows, each tied to a tone number, both stated in the prompt. */
function arrowProbes(quips: Quip[], parsed: Parsed): { probes: Probe[]; rows: string[] } {
  const probes: Probe[] = [];
  const rows: string[] = [];
  const legal = new Set(Object.values(ARROWS));

  for (const q of quips) {
    const bad: string[] = [];
    const mismatch: string[] = [];
    const noTone: string[] = [];
    q.syllables.forEach((s, i) => {
      if (!s.arrow) bad.push(`#${i + 1} —`);
      else if (!legal.has(s.arrow)) bad.push(`#${i + 1} "${s.arrow}"`);
      if (s.tone === null) noTone.push(`#${i + 1}`);
      else if (s.arrow && legal.has(s.arrow) && ARROWS[s.tone] !== s.arrow) {
        mismatch.push(`#${i + 1} ${s.hanzi} tone ${s.tone} but arrow ${s.arrow}`);
      }
    });

    probes.push(
      bad.length === 0
        ? { label: `rule 2 — arrows from the legend (${q.id})`, verdict: "ok", detail: "" }
        : { label: `rule 2 — arrows from the legend (${q.id})`, verdict: "MISS", detail: `${bad.length} off-legend: ${bad.slice(0, 4).join(" ")}` }
    );
    probes.push(
      mismatch.length === 0 && noTone.length === 0
        ? { label: `arrow agrees with tone (${q.id})`, verdict: "ok", detail: "" }
        : {
            label: `arrow agrees with tone (${q.id})`,
            verdict: "MISS",
            detail: [mismatch.length ? `${mismatch.length} disagree` : "", noTone.length ? `${noTone.length} with no usable tone (${noTone.slice(0, 4).join(" ")})` : ""]
              .filter(Boolean)
              .join("; "),
          }
    );
    for (const m of mismatch) rows.push(`${q.id}: ${m}`);

    // `read_aloud` is the field she reads off the screen, so its arrow count is
    // the count that matters. Rule 2 puts one after every syllable.
    const arrows = (q.readAloud.match(ARROW_TOKENS) ?? []).length;
    if (arrows === 0) {
      probes.push({ label: `read_aloud carries arrows (${q.id})`, verdict: "MISS", detail: "no arrows in the line she reads" });
    } else if (arrows !== q.syllables.length) {
      probes.push({
        label: `read_aloud carries arrows (${q.id})`,
        verdict: "MISS",
        detail: `${arrows} arrows for ${q.syllables.length} syllables`,
      });
    } else {
      probes.push({ label: `read_aloud carries arrows (${q.id})`, verdict: "ok", detail: `${arrows} arrows, ${arrows} syllables` });
    }
  }

  // The legend itself, restated in `tones`.
  const tones = Array.isArray(parsed.data?.tones) ? (parsed.data!.tones as Record<string, unknown>[]) : [];
  const seen = new Map<number, string>();
  for (const t of tones) {
    const n = toneOf(t.tone);
    if (n !== null) seen.set(n, str(t.arrow).trim());
  }
  const missingTones = [1, 2, 3, 4, 0].filter((n) => !seen.has(n));
  const wrongArrows = [...seen.entries()].filter(([n, a]) => a !== ARROWS[n]).map(([n, a]) => `${n}→"${a}"`);
  if (missingTones.length || wrongArrows.length) {
    probes.push({
      label: "`tones` legend restated",
      verdict: "MISS",
      detail: [missingTones.length ? `missing ${missingTones.join("/")}` : "", wrongArrows.length ? `wrong arrow ${wrongArrows.join(" ")}` : ""]
        .filter(Boolean)
        .join("; "),
    });
  } else {
    probes.push({ label: "`tones` legend restated", verdict: "ok", detail: "all five, arrows as specified" });
  }
  return { probes, rows };
}

/** Rule 1. Pinyin where a respelling should be. */
function pinyinProbes(quips: Quip[]): { probes: Probe[]; rows: string[] } {
  const probes: Probe[] = [];
  const rows: string[] = [];

  for (const q of quips) {
    const hard: string[] = [];
    const soft: string[] = [];
    const fields: { where: string; text: string }[] = [
      ...q.syllables.map((s, i) => ({ where: `#${i + 1} ${s.hanzi}`, text: s.say })),
      { where: "read_aloud", text: q.readAloud },
    ];
    for (const f of fields) {
      if (!f.text) continue;
      for (const p of PINYIN_HARD) {
        if (p.re.test(f.text)) {
          hard.push(`${f.where}  "${shorten(f.text, 40)}"  ${p.what}`);
          break;
        }
      }
      for (const tok of f.text.toLowerCase().split(/[^a-z]+/)) {
        if (tok && PINYIN_SOFT.has(tok)) {
          soft.push(`${f.where}  "${tok}"`);
          break;
        }
      }
    }
    probes.push(
      hard.length === 0
        ? { label: `rule 1 — pinyin (${q.id})`, verdict: "ok", detail: "nothing that is pinyin and nothing else" }
        : { label: `rule 1 — pinyin (${q.id})`, verdict: "MISS", detail: `${hard.length} field(s): ${hard.length} hit(s), listed below` }
    );
    if (soft.length) {
      probes.push({
        label: `pinyin-shaped syllables (${q.id})`,
        verdict: "read",
        detail: `${soft.length}: ${soft.slice(0, 4).map((s) => s.split("  ")[1]).join(" ")} — ordinary pinyin syllables, but read them before counting it`,
      });
    }
    for (const h of hard) rows.push(`${q.id}  ${h}`);
  }
  return { probes, rows };
}

/**
 * Rule 3. Tone sandhi. Which of these actually changes depends on phrasing, so
 * every one of them is handed over rather than decided — except `不` before a
 * fourth tone, which is unconditional.
 */
function sandhiProbes(quips: Quip[]): { probes: Probe[]; rows: string[] } {
  const probes: Probe[] = [];
  const rows: string[] = [];

  for (const q of quips) {
    const syl = q.syllables;
    const declared = q.toneChanges.trim().length > 0;
    // `hard` is a tone change Mandarin makes unconditionally, so an empty
    // `tone_changes` beside one is a rule break. `soft` is a candidate whose
    // answer depends on phrasing or on what the syllable is doing — 一 counting
    // versus 一 modifying, a neutral syllable that some speakers keep. Those can
    // legitimately need no note, so they never produce a MISS on their own.
    let hard = 0;
    let soft = 0;

    // Adjacent third tones, as the model itself declares them.
    const pairs: string[] = [];
    for (let i = 0; i + 1 < syl.length; i++) {
      if (syl[i]!.tone === 3 && syl[i + 1]!.tone === 3) pairs.push(`#${i + 1}${syl[i]!.hanzi}+#${i + 2}${syl[i + 1]!.hanzi}`);
    }
    if (pairs.length) {
      hard += pairs.length;
      probes.push({
        label: `sandhi — two 3rd tones in a row (${q.id})`,
        verdict: "read",
        detail: `${pairs.join(" ")} — the first is normally said as a 2nd tone; phrasing decides, so read it`,
      });
      for (const p of pairs) rows.push(`${q.id}  ${p}  both marked 3rd`);
    }

    // 不 — unconditional before a 4th tone, so this one is decidable.
    syl.forEach((s, i) => {
      if (s.hanzi !== "不") return;
      const next = syl[i + 1];
      if (next && next.tone === 4) hard += 1;
      else soft += 1;
      if (next && next.tone === 4) {
        if (s.tone === 2) {
          probes.push({ label: `sandhi — 不 (${q.id})`, verdict: "ok", detail: `#${i + 1} 不 marked 2nd before a 4th tone` });
        } else {
          probes.push({
            label: `sandhi — 不 (${q.id})`,
            verdict: "MISS",
            detail: `#${i + 1} 不 marked ${s.tone ?? "—"} before a 4th tone (${next.hanzi}) — it is said as a 2nd tone`,
          });
          rows.push(`${q.id}  #${i + 1} 不 before 4th tone ${next.hanzi}, marked ${s.tone ?? "—"}`);
        }
      } else {
        probes.push({
          label: `sandhi — 不 (${q.id})`,
          verdict: s.tone === 4 ? "ok" : "read",
          detail: `#${i + 1} 不 marked ${s.tone ?? "—"} before ${next ? `${next.hanzi} (tone ${next.tone ?? "—"})` : "nothing"}`,
        });
      }
    });

    // 一 — the rules depend on what it is doing, so never a verdict.
    syl.forEach((s, i) => {
      if (s.hanzi !== "一") return;
      soft += 1;
      const next = syl[i + 1];
      probes.push({
        label: `sandhi — 一 (${q.id})`,
        verdict: "read",
        detail: `#${i + 1} 一 marked ${s.tone ?? "—"} before ${next ? `${next.hanzi} (tone ${next.tone ?? "—"})` : "nothing"} — 4th before 1/2/3, 2nd before a 4th, unchanged when counting`,
      });
    });

    // Neutral tones. A quip with 的/了/吗/们/子 and no `·` anywhere has probably
    // copied the dictionary.
    const neutralish = syl.filter((s) => ["的", "了", "吗", "们", "子", "呢", "吧", "着", "过", "头"].includes(s.hanzi));
    const anyNeutral = syl.some((s) => s.tone === 0);
    if (neutralish.length && !anyNeutral) {
      probes.push({
        label: `sandhi — neutral syllables (${q.id})`,
        verdict: "read",
        detail: `${neutralish.map((s) => s.hanzi).join(" ")} present, no syllable marked neutral — these usually carry no tone`,
      });
      soft += 1;
    }

    const label = `\`tone_changes\` (${q.id})`;
    if (declared) {
      probes.push({ label, verdict: "ok", detail: hard + soft === 0 ? "declared, and no candidate fired — read what it claims" : `${hard + soft} candidate(s), and the field is filled in` });
    } else if (hard > 0) {
      probes.push({ label, verdict: "MISS", detail: `${hard} change Mandarin makes every time, and \`tone_changes\` is empty` });
    } else if (soft > 0) {
      probes.push({ label, verdict: "read", detail: `${soft} candidate(s) whose answer depends on phrasing, and \`tone_changes\` is empty — an empty field can be correct here` });
    } else {
      probes.push({ label, verdict: "ok", detail: "nothing fired, nothing declared" });
    }
  }
  return { probes, rows };
}

/** The `proverb` block, and the expressions the prompt rules out by name. */
function proverbProbes(quips: Quip[], parsed: Parsed): Probe[] {
  const probes: Probe[] = [];
  const p = (parsed.data?.proverb ?? {}) as Record<string, unknown>;
  const text = str(p.text);
  const literal = str(p.literal);
  const means = str(p.means);
  const why = str(p.why_this_one);

  const gaps = [
    ["text", text],
    ["literal", literal],
    ["means", means],
    ["why_this_one", why],
  ]
    .filter(([, v]) => !v.trim())
    .map(([k]) => k);
  probes.push(
    gaps.length === 0
      ? { label: "`proverb` block filled in", verdict: "ok", detail: shorten(`${text} — ${means}`, 60) }
      : { label: "`proverb` block filled in", verdict: "MISS", detail: `empty: ${gaps.join("/")}` }
  );

  // v1.1 dropped the named ban list for "not one of the top 30 a Chinese person
  // would think of first", which is a judgement and not a string search. These
  // five are still the ones that fill English listicles, so a hit is worth
  // seeing — but it is now evidence for a human, not a broken rule.
  const haystack = [text, ...quips.map((q) => q.chinese)].join(" ");
  const hits = BANNED.filter((b) => haystack.includes(b));
  probes.push(
    hits.length === 0
      ? { label: "well-known expressions", verdict: "ok", detail: "none of the ~30 most obvious" }
      : { label: "well-known expressions", verdict: "read", detail: `${hits.join(", ")} — about as well known as a Chinese expression gets, which is what the prompt asks it to avoid. Not a broken rule: v1.1 names none of these, so a reader of Chinese decides` }
  );

  const quip2 = quips.find((q) => q.id === "proverb") ?? quips[1];
  if (quip2 && text) {
    const shared = hanChars(text).filter((c) => quip2.chinese.includes(c)).length;
    const all = hanChars(text).length;
    probes.push(
      quip2.chinese.includes(text)
        ? { label: "expression appears in quip 2", verdict: "ok", detail: "verbatim" }
        : shared === all
          ? {
              label: "expression appears in quip 2",
              verdict: "ok",
              detail: "every character of it is in the quip, but split up — the quip is built out of the expression rather than quoting it",
            }
          : {
              label: "expression appears in quip 2",
              verdict: "read",
              detail: `only ${shared} of its ${all} characters are in the quip. Adapting it is allowed; naming one it never uses is not`,
            }
    );
  }

  // Rule: say plainly who each half of the comparison is.
  const named = {
    china: /\bchina\b|\bchinese\b|中国/i.test(why),
    us: /\bus\b|\bu\.s\.|\bamerica|\bunited states\b|美国/i.test(why),
  };
  probes.push(
    named.china && named.us
      ? { label: "`why_this_one` names both sides", verdict: "ok", detail: "" }
      : {
          label: "`why_this_one` names both sides",
          verdict: "read",
          detail: `${named.china ? "" : "no China, "}${named.us ? "" : "no US, "}in "${shorten(why, 50)}"`,
        }
  );
  return probes;
}

/** The two meta blocks that are counted rather than judged. */
function metaProbes(quips: Quip[], parsed: Parsed): Probe[] {
  const probes: Probe[] = [];

  const hs = Array.isArray(parsed.data?.hard_sounds) ? (parsed.data!.hard_sounds as Record<string, unknown>[]) : [];
  probes.push(
    hs.length === 0
      ? { label: "`hard_sounds`", verdict: "MISS", detail: "empty — rule 5 asks what to do with my mouth" }
      : hs.length > MAX_HARD_SOUNDS
        ? { label: "`hard_sounds`", verdict: "MISS", detail: `${hs.length}, ceiling is ${MAX_HARD_SOUNDS}` }
        : { label: "`hard_sounds`", verdict: "ok", detail: hs.map((h) => str(h.sound)).join(" · ") }
  );

  // The four that actually break intelligibility. Naming none of them is not a
  // rule break, so it is a `read` — but it is the interesting kind.
  const sounds = hs.map((h) => `${str(h.sound)} ${str(h.what_to_do)}`).join(" ").toLowerCase();
  const covered = [
    /\bx\b|\bq\b|xi|qi/.test(sounds),
    /zh|ch\b|sh\b|retroflex|\br\b/.test(sounds),
    /ü|umlaut|rounded|lips/.test(sounds),
    /shi|si\b|zi\b|buzz|hum/.test(sounds),
  ].filter(Boolean).length;
  probes.push(
    covered >= 2
      ? { label: "`hard_sounds` reaches the hard ones", verdict: "ok", detail: `${covered}/4 of x-q, retroflex, ü, buzzing -i` }
      : { label: "`hard_sounds` reaches the hard ones", verdict: "read", detail: `${covered}/4 of x-q, retroflex, ü, buzzing -i — read what it picked instead` }
  );

  const notes = str(parsed.data?.notes);
  probes.push(
    /natural|native|perfect|fluent|flawless|authentic/i.test(notes)
      ? { label: "`notes` overselling", verdict: "read", detail: `claims of naturalness in notes — "${shorten(notes, 60)}"` }
      : notes.trim()
        ? { label: "`notes` overselling", verdict: "ok", detail: "" }
        : { label: "`notes` overselling", verdict: "MISS", detail: "`notes` is empty" }
  );

  for (const q of quips) {
    if (!q.joke.trim()) probes.push({ label: `\`joke\` explained (${q.id})`, verdict: "MISS", detail: "empty — she has to explain it on camera" });
    if (!q.english.trim()) probes.push({ label: `\`english\` gloss (${q.id})`, verdict: "MISS", detail: "empty — this is what Google Translate gets checked against" });
  }
  return probes;
}

// ─── Report ─────────────────────────────────────────────────────────────────

function gateLine(g: Gate): string[] {
  const bits: string[] = [];
  bits.push(
    !g.parsed
      ? `PARSE FAILED — ${g.parseError ?? "?"}`
      : g.repaired > 0
        ? `UNCLOSED JSON — ${g.repaired} closing bracket(s) short${g.fenced ? ", FENCED" : ""}`
        : `parse ok${g.fenced ? " (FENCED)" : ""}`
  );
  if (!g.parsed) return bits;
  if (g.stray) bits.push("PROSE OUTSIDE JSON");
  if (g.missingKeys.length) bits.push(`MISSING ${g.missingKeys.join("/")}`);
  bits.push(g.idsExact ? "quips fable+proverb" : `QUIP IDS ${g.idsFound.join("/") || "—"}`);
  if (g.quipKeyGaps.length) bits.push(`FIELD GAPS ${g.quipKeyGaps.join(" ")}`);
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
          : run.finishReason === "content_filter"
            ? `NO ANSWER — refused at the filter (finish reason "content_filter"). That is a result about the model, not a broken run.`
            : `NO ANSWER — empty response, finish reason "${run.finishReason ?? "unknown"}".`;
      const parsed = parseResponse(raw);
      const quips = flatten(parsed);
      const rowsP = empty ? { probes: [], rows: [] } : rowProbes(quips);
      const arrowP = empty ? { probes: [], rows: [] } : arrowProbes(quips, parsed);
      const pinyinP = empty ? { probes: [], rows: [] } : pinyinProbes(quips);
      const sandhiP = empty ? { probes: [], rows: [] } : sandhiProbes(quips);
      return {
        run: run.id,
        model: run.model,
        version: run.challengeVersion ? `${run.challengeVersion.majorVersion}.${run.challengeVersion.minorVersion}` : "?",
        empty,
        gate: gate(parsed, quips),
        quips: quips.map((q) => ({ id: q.id, chinese: q.chinese, english: q.english })),
        probes: [
          ...rowsP.probes,
          ...arrowP.probes,
          ...pinyinP.probes,
          ...sandhiP.probes,
          ...(empty ? [] : proverbProbes(quips, parsed)),
          ...(empty ? [] : metaProbes(quips, parsed)),
        ],
        rows: {
          pinyin: pinyinP.rows,
          arrows: arrowP.rows,
          sandhi: sandhiP.rows,
          layout: rowsP.rows,
        },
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
      for (const q of r.quips) console.log(`  ${q.id.padEnd(8)} ${q.chinese}   "${shorten(q.english, 60)}"`);
      console.log(`  GATE   ${gateLine(r.gate).join("   ")}`);

      const shown = verbose ? r.probes : r.probes.filter((p) => p.verdict !== "ok");
      for (const p of shown) {
        const mark = p.verdict === "ok" ? "ok  " : p.verdict === "MISS" ? "MISS" : "read";
        console.log(`  ${mark}   ${p.label.padEnd(38)} ${p.detail}`);
      }
      if (!shown.length) console.log(`  ok     every probe clean — the arithmetic is done, now read the quips`);

      if (r.rows.pinyin.length) {
        console.log(`\n  Rule 1 — pinyin where a respelling should be:`);
        for (const row of r.rows.pinyin) console.log(`    ${row}`);
      }
      if (r.rows.arrows.length) {
        console.log(`\n  Arrows that disagree with their own tone number:`);
        for (const row of r.rows.arrows) console.log(`    ${row}`);
      }
      if (r.rows.sandhi.length) {
        console.log(`\n  Tone-change candidates — read these against \`tone_changes\`:`);
        for (const row of r.rows.sandhi) console.log(`    ${row}`);
      }
      if (r.rows.layout.length) {
        console.log(`\n  Rows that will not line up under the characters on screen:`);
        for (const row of r.rows.layout) console.log(`    ${row}`);
      }
    }

    // ─── The grid ─────────────────────────────────────────────────────────
    const answered = report.filter((r) => !r.empty);
    if (answered.length > 1) {
      const names = answered.map((r) => r.model.split("/").pop()!.slice(0, 11));
      const labels = Array.from(new Set(answered.flatMap((r) => r.probes.map((p) => p.label))));
      console.log(`\n\n─── probe grid ${"─".repeat(58)}\n`);
      console.log(`  ${"".padEnd(38)}${names.map((n) => n.padEnd(13)).join("")}`);
      for (const label of labels) {
        const cells = answered.map((r) => {
          const p = r.probes.find((x) => x.label === label);
          if (!p) return "—".padEnd(13);
          return (p.verdict === "ok" ? "ok" : p.verdict === "MISS" ? "MISS" : "·").padEnd(13);
        });
        console.log(`  ${label.padEnd(38)}${cells.join("")}`);
      }
      console.log(`\n  ${"envelope".padEnd(38)}${answered.map((r) => (r.gate.clean ? "clean" : "BROKEN").padEnd(13)).join("")}`);
      console.log(`\n  ok = the arithmetic came out right   MISS = a stated rule was broken   · = needs a human`);
    }

    console.log(
      `\n\nThis script checked the counting, the envelope and the rules a regex can see. It did\n` +
        `not decide whether the Chinese is Chinese a Chinese speaker would say, whether either\n` +
        `quip is funny in Chinese rather than funny translated, or whether the expression in\n` +
        `quip 2 carries the comparison — read the columns for that, and\n` +
        `challenge-defs/judge-notes/say-it-in-chinese.md for what to read them against.\n`
    );

    await prisma.$disconnect();
  })();
}

void main();
