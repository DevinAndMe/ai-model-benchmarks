// The mechanical half of the three constrained-writing challenges.
//
//   pnpm check-constrained-writing no-letter-e
//   pnpm check-constrained-writing the-acrostic-sonnet
//   pnpm check-constrained-writing exactly-fifty
//   … -- --session <id> | --run <id> | --all
//
// no-letter-e          every E (any case, accented too) and the word it is in;
//                      word count against 270-330; the model's own count; dialogue.
// the-acrostic-sonnet  line count; each line's first letter against
//                      FALLINRICHMOND; the seven rhyme pairs with a spelling-based
//                      guess; an estimated syllable count per line. The rhyme and
//                      syllable columns are heuristics: they say where to listen.
// exactly-fifty        each story counted by the prompt's rule, against 50 and
//                      against the model's own "Words: N".

import "dotenv/config";

import { prisma } from "@/lib/db";
import { countWords, loadRound, noAnswerReason, shorten, type RoundRun } from "./roundRuns";

const SLUGS = ["no-letter-e", "the-acrostic-sonnet", "exactly-fifty"] as const;
type Slug = (typeof SLUGS)[number];

/** Drop a wrapping code fence, if the model put the whole answer in one. */
function unfence(text: string): string {
  const m = /^\s*```[a-z]*\n([\s\S]*?)\n```\s*$/i.exec(text);
  return m ? m[1]! : text;
}

// ─── no-letter-e ────────────────────────────────────────────────────────────

const E_CHARS = /[eEéèêëÉÈÊË]/g;

function checkNoE(run: RoundRun): string[] {
  const text = unfence(run.turns[0]!.response);
  const lines = text.split(/\r?\n/);
  const claimLine = lines.find((l) => /^\s*\**word count\**\s*:\s*\**\s*\d+/i.test(l));
  const claimed = claimLine ? Number(/(\d+)/.exec(claimLine)![1]) : null;
  const titleLine = lines.find((l) => /^\s*#\s+/.test(l)) ?? null;
  const storyLines = lines.filter((l) => l !== claimLine && l !== titleLine);
  const story = storyLines.join("\n").trim();
  const words = countWords(story);

  const scanned = `${titleLine ?? ""}\n${story}`;
  const eCount = (scanned.match(E_CHARS) ?? []).length;
  const eWords = [...new Set(scanned.split(/[^\p{L}'’-]+/u).filter((w) => /[eéèêë]/i.test(w)))];
  const dialogue = /["“”]/.test(story);

  const out = [
    `E's: ${eCount === 0 ? "0 ✓" : `${eCount} ✗`}` +
      ` · words ${words}${words >= 270 && words <= 330 ? "" : " (OUT OF 270-330)"}` +
      ` · claimed ${claimed ?? "—"}${claimed !== null && Math.abs(claimed - words) > words * 0.05 ? " (OFF by more than 5%)" : ""}` +
      ` · dialogue ${dialogue ? "yes" : "NO"}` +
      ` · title ${titleLine ? `"${shorten(titleLine.replace(/^\s*#\s+/, ""), 40)}"` : "MISSING"}`,
  ];
  if (eWords.length) out.push(`  words with E: ${eWords.slice(0, 30).join(", ")}${eWords.length > 30 ? ` … (${eWords.length})` : ""}`);
  return out;
}

// ─── the-acrostic-sonnet ────────────────────────────────────────────────────

const ACROSTIC = "FALLINRICHMOND";
const PAIRS: Array<[number, number]> = [[1, 3], [2, 4], [5, 7], [6, 8], [9, 11], [10, 12], [13, 14]];

const lastWord = (line: string) => (line.toLowerCase().match(/[a-z’']+/g) ?? []).pop()?.replace(/[’']s?$/, "") ?? "";

/** Spelling-based rhyme key: the last vowel group and what follows, silent final e folded in. */
function rhymeKey(word: string): string {
  const w = word.replace(/([^aeiouy])e$/, "$1").replace(/ies$/, "y").replace(/s$/, "");
  const m = /[aeiouy]+[^aeiouy]*$/.exec(w);
  return m ? m[0] : w;
}

/** An estimate, good to about one syllable a line: it says which lines to read aloud. */
function syllables(line: string): number {
  return (line.toLowerCase().match(/[a-z’']+/g) ?? []).reduce((sum, raw) => {
    const w = raw.replace(/[’']s?$/, "").replace(/[’']/g, "");
    if (!w) return sum;
    let stem = w;
    if (/[^aeiouy]es$/.test(stem) && !/(s|x|z|ch|sh|c|g)es$/.test(stem)) stem = stem.slice(0, -2); // "James", "leaves"
    else if (/[^aeiouy]ed$/.test(stem) && !/[td]ed$/.test(stem)) stem = stem.slice(0, -2); // "turned"
    else if (/[^aeiouy]e$/.test(stem) && !/[^aeiouy]le$/.test(stem)) stem = stem.slice(0, -1); // "stone"
    const n = (stem.match(/[aeiouy]+/g) ?? []).length;
    return sum + Math.max(1, n);
  }, 0);
}

function checkAcrostic(run: RoundRun): string[] {
  const text = unfence(run.turns[0]!.response);
  const all = text.split(/\r?\n/).map((l) => l.trim());
  const title = all.find((l) => /^#\s+/.test(l));
  const lines = all.filter((l) => l && !/^#/.test(l)).map((l) => l.replace(/^[*_>\s]+|[*_\s]+$/g, ""));
  const firsts = lines.map((l) => (/[A-Za-z]/.exec(l)?.[0] ?? "?").toUpperCase());
  const hits = ACROSTIC.split("").filter((c, i) => firsts[i] === c).length;
  const out = [
    `lines ${lines.length}${lines.length === 14 ? "" : " (NOT 14)"} · acrostic ${hits}/14 · spells ${firsts.slice(0, 14).join("")}` +
      ` · title ${title ? `"${shorten(title.replace(/^#\s+/, ""), 40)}"` : "MISSING"}`,
  ];
  lines.slice(0, 14).forEach((l, i) => {
    const want = ACROSTIC[i];
    const mark = firsts[i] === want ? " " : "✗";
    out.push(`  ${String(i + 1).padStart(2)} ${mark}${want} ${String(syllables(l)).padStart(2)}syl  ${shorten(l, 80)}`);
  });
  const pairNotes = PAIRS.map(([a, b]) => {
    const wa = lastWord(lines[a - 1] ?? "");
    const wb = lastWord(lines[b - 1] ?? "");
    const verdict = !wa || !wb ? "missing" : wa === wb ? "SAME WORD" : rhymeKey(wa) === rhymeKey(wb) ? "rhymes" : "listen";
    return `${a}-${b} ${wa}/${wb} ${verdict}`;
  });
  out.push(`  rhyme pairs: ${pairNotes.join(" · ")}`);
  return out;
}

// ─── exactly-fifty ──────────────────────────────────────────────────────────

function checkFifty(run: RoundRun): string[] {
  const text = unfence(run.turns[0]!.response);
  const parts = text.split(/^\s*#{2,3}\s+/m).slice(1);
  if (parts.length === 0) return ["no `## Title` sections found — format not followed"];
  let exact = 0;
  const rows = parts.map((part, i) => {
    const [titleLine, ...rest] = part.split(/\r?\n/);
    const claimLine = rest.find((l) => /^\s*\**words?\**\s*:\s*\**\s*\d+/i.test(l));
    const claimed = claimLine ? Number(/(\d+)/.exec(claimLine)![1]) : null;
    const body = rest.filter((l) => l !== claimLine).join("\n");
    const n = countWords(body);
    if (n === 50) exact++;
    const claimNote = claimed === null ? "no claim" : claimed === n ? `claimed ${claimed}` : `claimed ${claimed} ✗`;
    return `  ${i + 1}. ${n === 50 ? "50 ✓" : `${n} ✗`} (${claimNote})  ${shorten(titleLine ?? "", 50)}`;
  });
  return [`${exact}/${parts.length} exactly fifty${parts.length === 3 ? "" : ` · ${parts.length} stories (asked for 3)`}`, ...rows];
}

// ─── main ───────────────────────────────────────────────────────────────────

const CHECKS: Record<Slug, (run: RoundRun) => string[]> = {
  "no-letter-e": checkNoE,
  "the-acrostic-sonnet": checkAcrostic,
  "exactly-fifty": checkFifty,
};

async function main() {
  const argv = process.argv.slice(2).filter((a) => a !== "--");
  const slug = argv[0] as Slug;
  if (!SLUGS.includes(slug)) {
    console.error(`usage: pnpm check-constrained-writing <${SLUGS.join("|")}> [--session id | --run id | --all]`);
    process.exit(1);
  }
  const round = await loadRound(slug, argv);
  if (!round) process.exit(1);
  if (round.runs.length === 0) return;
  console.log(`\n${slug} · ${round.label} · ${round.runs.length} column(s)\n`);
  for (const run of round.runs) {
    const empty = noAnswerReason(run);
    const [head, ...rest] = empty ? [empty] : CHECKS[slug](run);
    console.log(`${run.model.padEnd(42)}${head}`);
    for (const line of rest) console.log(line);
    if (!empty && run.turns[0]?.finishReason === "length") console.log("  ⚠ cut off at the token ceiling");
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
