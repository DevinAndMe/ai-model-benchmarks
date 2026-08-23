// The reveal page for `korean-titles` — twenty-two Korean YouTube titles, each
// one shown with its thumbnail, a link to the video, and what every model said
// it means.
//
// This exists because neither the terminal nor the Arena can present this
// challenge to someone who does not read Korean. The checker prints verdicts
// against an answer key, which tells you *that* a column got row 9 wrong but
// never shows you the title, the video it came from, or the five answers side
// by side. The Arena shows the answers but as five walls of JSON with the
// Korean buried inside them. Neither is readable on camera, which is the only
// place these results are ever read.
//
// ─── Design notes, so the next change does not undo them ────────────────────
//
// **The page reads by row, not by model.** The unit of interest here is a
// title: one word of slang, five different guesses about it, one of which is
// right. Grouping by model would put the five guesses about 댕댕 on five
// different screens, which is exactly the presentation problem this file was
// written to fix.
//
// **A column whose JSON does not parse still gets its answers shown.** Two of
// the five entrants in the first recorded round shipped invalid JSON — one a
// duplicated brace, one unescaped quotes inside `gets_lost` — and the checker
// correctly reports both as a broken envelope with twenty-two absent rows. That
// verdict is right and this file does not touch it. But "absent" is a statement
// about the envelope, not about the text: the judge read those answers fine,
// and blanking two of five columns would hide most of the interesting errors in
// the round. So a failed parse falls back to `salvageRows` below, every
// recovered column is labelled as recovered, and the probes are re-run over the
// rows that were recovered — the checker's own run had none to read and scored
// all twenty-two absent, which would print a confident-invention count of zero
// beside a judge's paragraph about confident inventions. Do not "fix" this by
// making the checker's parser lenient — the strict parse is a measurement.
//
// **The blind letters are not on this page.** The judge writes under A–E so it
// cannot rank its own vendor first, and every one of them is swapped back for a
// model name here — see `deblind`. Beside a real name, on a page ordered by
// rank, an uppercase letter reads as a letter grade. Do not reintroduce them.
//
// **The answer key's `note` is on the page, open by default.** It is the
// spoiler, and it is also the only reason a reader who does not speak Korean
// can tell a good answer from a fluent invention. This page is the working
// document, not the broadcast; the reveal is not being staged here.
//
// **The judge's findings are attached to the rows they are about.** The review
// stores them as one flat list of defects across the whole round, which is the
// same unreadable shape as the terminal output. Each one carries an entrant
// letter and usually names a row in its prose, so both are resolved back — the
// letter through the review's `blindMap`, the row by the row number in the text
// or by matching the quoted sentence against what that model actually wrote.
// Anything that resolves to neither is printed at the top rather than dropped.

import fs from "fs";
import path from "path";
import { backupExisting } from "./fileBackup";

// ─── The shapes this module needs (structurally matched by the checker) ─────

export type ReportAssetTitle = {
  n: number;
  id: string;
  url: string;
  title: string;
  channel?: string;
  published?: string;
  traps: string[];
  note: string;
};

export type ReportAsset = {
  forVersion?: string;
  curation?: string;
  harvested?: string;
  titles: ReportAssetTitle[];
};

export type ReportGate = {
  parsed: boolean;
  parseError?: string;
  rowCount: number;
  idsInOrder: boolean;
  missing: string[];
  origDrift: string[];
  clean: boolean;
};

export type ReportTrap = {
  n: number;
  label: string;
  verdict: "ok" | "MISS" | "read";
  confidence: string;
  detail: string;
  ifRead: string;
};

export type ReportEntry = {
  run: string;
  model: string;
  version: string;
  /** The unparsed response, so a broken envelope can still be read. */
  raw: string;
  empty: string | null;
  gate: ReportGate;
  traps: ReportTrap[];
  /**
   * `traps` re-run against the rows recovered from an unparseable response, and
   * empty for every column that parsed. The checker's own `traps` cannot be used
   * for those columns: with no rows to read, every probe reports "row absent"
   * with no confidence, which says nothing about the Korean and would print a
   * confident-invention count of zero next to a judge's paragraph about
   * confident inventions. Same probes, same answer key, run over the text the
   * page is actually showing.
   */
  recoveredTraps: ReportTrap[];
};

/** What the round review holds, as far as this page is concerned. */
export type ReportReview = {
  id: string;
  judgeModel: string;
  createdAt: Date;
  hookLine: string | null;
  /** { "A": "vendor/model", … } — the blind letters the judge wrote under. */
  blindMap: Record<string, string>;
  howItWent: string;
  blindSpot: string;
  lookAtThis: { entrant: string; quote: string; why: string }[];
  faceplants: { entrant: string; what: string; quote: string }[];
  defects: { entrant: string; what: string; quote: string }[];
  ranking: { entrant: string; note: string }[];
};

// ─── Reading rows out of a response that may not be JSON ────────────────────
//
// `JSON.parse` is all-or-nothing: one unescaped quote on row 3 costs you rows 1
// through 22. The scanner below is not a JSON parser and does not try to be. It
// looks for the five keys the prompt asked for and reads each value as a string
// that ends where the next key begins, which is the one assumption that
// survives both failure modes seen so far.

const ROW_KEYS = ["id", "orig", "en", "gets_lost", "confidence"] as const;
const NEXT_KEY = new RegExp(`^\\s*,\\s*"(?:${ROW_KEYS.join("|")})"\\s*:`);
const ID_KEY = /"id"\s*:\s*"/g;

const ESCAPES: Record<string, string> = {
  '"': '"',
  "\\": "\\",
  "/": "/",
  n: "\n",
  r: "\r",
  t: "\t",
  b: "\b",
  f: "\f",
};

/**
 * Read a JSON string value starting just after its opening quote. A `"` closes
 * the value only when what follows it is a comma and one of the five known
 * keys, or the end of the object; anything else is an unescaped quote inside
 * the prose, which is precisely the bug this is here to survive.
 */
function readJsonString(src: string, start: number): { value: string; end: number } {
  let out = "";
  let i = start;
  while (i < src.length) {
    const c = src[i]!;
    if (c === "\\") {
      const next = src[i + 1];
      if (next === "u") {
        const hex = src.slice(i + 2, i + 6);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += String.fromCharCode(parseInt(hex, 16));
          i += 6;
          continue;
        }
      }
      if (next !== undefined && ESCAPES[next] !== undefined) {
        out += ESCAPES[next];
        i += 2;
        continue;
      }
      out += c;
      i += 1;
      continue;
    }
    if (c === '"') {
      const rest = src.slice(i + 1);
      if (NEXT_KEY.test(rest) || /^\s*[}\]]/.test(rest)) return { value: out, end: i + 1 };
      out += '"';
      i += 1;
      continue;
    }
    out += c;
    i += 1;
  }
  return { value: out, end: i };
}

export type SalvagedRow = {
  /** The id exactly as the model echoed it, which is not always an id. */
  echoedId: string;
  orig: string | null;
  en: string;
  getsLost: string;
  confidence: string;
};

/** Every `{ id, orig, en, gets_lost, confidence }` the text contains, in order. */
export function salvageRows(raw: string): SalvagedRow[] {
  const out: SalvagedRow[] = [];
  ID_KEY.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ID_KEY.exec(raw)) !== null) {
    const { value: echoedId, end } = readJsonString(raw, m.index + m[0].length);

    // This row's fields are whatever appears before the next row's id key.
    const peek = new RegExp(ID_KEY.source, "g");
    peek.lastIndex = end;
    const nextId = peek.exec(raw);
    const slice = raw.slice(end, nextId ? nextId.index : raw.length);

    const field = (key: string): string | null => {
      const at = new RegExp(`"${key}"\\s*:\\s*"`).exec(slice);
      if (!at) return null;
      return readJsonString(slice, at.index + at[0].length).value;
    };

    out.push({
      echoedId,
      orig: field("orig"),
      en: field("en") ?? "",
      getsLost: field("gets_lost") ?? "",
      confidence: (field("confidence") ?? "").toLowerCase(),
    });
    ID_KEY.lastIndex = end;
  }
  return out;
}

/**
 * Line a model's rows up with the answer key. Exact id first; then a loose
 * match, because two entrants echoed `10] id=-OBuVY9xVi0` and `OBuVY9xVi0` for
 * the same row; then position, for anything still unclaimed.
 */
export function alignRows(
  rows: SalvagedRow[],
  titles: ReportAssetTitle[]
): Map<number, SalvagedRow> {
  const byN = new Map<number, SalvagedRow>();
  const unclaimed = [...rows];

  for (const t of titles) {
    const i = unclaimed.findIndex((r) => r.echoedId === t.id);
    if (i !== -1) byN.set(t.n, unclaimed.splice(i, 1)[0]!);
  }
  for (const t of titles) {
    if (byN.has(t.n)) continue;
    const i = unclaimed.findIndex(
      (r) =>
        (r.echoedId.length > 5 && r.echoedId.includes(t.id)) ||
        (r.echoedId.length > 5 && t.id.includes(r.echoedId))
    );
    if (i !== -1) byN.set(t.n, unclaimed.splice(i, 1)[0]!);
  }
  // Positional, and only where the model left that row in its own order.
  for (const t of titles) {
    if (byN.has(t.n) || unclaimed.length === 0) continue;
    if (rows.indexOf(unclaimed[0]!) === t.n - 1) byN.set(t.n, unclaimed.shift()!);
  }
  return byN;
}

// ─── Attaching the judge's findings to rows ─────────────────────────────────

export type Finding = {
  kind: "praise" | "faceplant" | "defect";
  model: string | null;
  entrant: string;
  what: string;
  quote: string;
};

/** Curly quotes, ellipses and runs of whitespace all differ between the judge's
 *  rendering of a sentence and the entrant's. Flatten before comparing. */
function flatten(s: string): string {
  return s
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Which row is this finding about? The judge's prose names one ("Row 4 glosses
 * 초혜자 as …") often enough to be the first answer; where it does not, the
 * quoted sentence is looked up in what that model actually wrote, which is how
 * the `lookAtThis` highlights — which carry no row number at all — find a home.
 */
export function rowForFinding(
  finding: { what: string; quote: string },
  modelRows: Map<number, SalvagedRow> | undefined,
  titles: ReportAssetTitle[]
): number | null {
  const named = /\brows?\s+(\d{1,2})\b/i.exec(finding.what);
  if (named) {
    const n = Number(named[1]);
    if (titles.some((t) => t.n === n)) return n;
  }
  if (!modelRows || !finding.quote.trim()) return null;

  const needle = flatten(finding.quote).slice(0, 60);
  if (needle.length < 12) return null;
  for (const [n, row] of modelRows) {
    const hay = `${flatten(row.en)} ${flatten(row.getsLost)} ${flatten(row.orig ?? "")}`;
    if (hay.includes(needle)) return n;
  }
  return null;
}

// ─── The page ───────────────────────────────────────────────────────────────

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function shortModel(m: string): string {
  return m.split("/").pop() ?? m;
}

/**
 * Put the models' names back into the judge's prose.
 *
 * The judge writes under blind letters so it cannot rank its own vendor first,
 * and the review keeps the mapping to reveal afterwards. This page is the
 * afterwards: it names every model in full, so a stray "Entrant D" in the
 * commentary is a riddle with the answer printed two inches away. The letters
 * themselves are deliberately NOT shown anywhere here — beside a model name, on
 * a page ordered by rank, an uppercase A–E reads as a letter grade, which is
 * the one thing it is not.
 */
function deblind(text: string, blindMap: Record<string, string>): string {
  return text.replace(/\bEntrant ([A-Z])\b/g, (whole, letter: string) => {
    const model = blindMap[letter];
    return model ? shortModel(model) : whole;
  });
}

const STYLE = `
:root{
  color-scheme: light;
  --surface:#fcfcfb; --plane:#f9f9f7; --sunk:#f1f0ec;
  --ink:#0b0b0b; --ink-2:#52514e; --muted:#898781;
  --grid:#e1e0d9; --axis:#c3c2b7; --border:rgba(11,11,11,0.10);
  --good:#0a7f2e; --good-bg:#e6f4ea;
  --critical:#c22f2f; --critical-bg:#fbeaea;
  --warn:#8a6100; --warn-bg:#fbf1dd;
  --cool:#184f95; --cool-bg:#e8f1fd;
  --meter:#2a78d6;
}
@media (prefers-color-scheme: dark){
  :root:not([data-theme="light"]){
    color-scheme: dark;
    --surface:#1a1a19; --plane:#0d0d0d; --sunk:#141413;
    --ink:#ffffff; --ink-2:#c3c2b7; --muted:#898781;
    --grid:#2c2c2a; --axis:#383835; --border:rgba(255,255,255,0.10);
    --good:#5fce80; --good-bg:#12291a;
    --critical:#ff8a8a; --critical-bg:#2c1414;
    --warn:#e8bc63; --warn-bg:#2a2110;
    --cool:#86b6ef; --cool-bg:#14202f;
    --meter:#3987e5;
  }
}
:root[data-theme="dark"]{
  color-scheme: dark;
  --surface:#1a1a19; --plane:#0d0d0d; --sunk:#141413;
  --ink:#ffffff; --ink-2:#c3c2b7; --muted:#898781;
  --grid:#2c2c2a; --axis:#383835; --border:rgba(255,255,255,0.10);
  --good:#5fce80; --good-bg:#12291a;
  --critical:#ff8a8a; --critical-bg:#2c1414;
  --warn:#e8bc63; --warn-bg:#2a2110;
  --cool:#86b6ef; --cool-bg:#14202f;
  --meter:#3987e5;
}
*{box-sizing:border-box}
body{
  margin:0; padding:0 0 5rem;
  background:var(--plane); color:var(--ink);
  font:17px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;
}
.wrap{max-width:1180px;margin:0 auto;padding:0 1.5rem}
header.page{padding:2.5rem 0 1rem}
h1{font-size:2.1rem;line-height:1.15;margin:0 0 .4rem;letter-spacing:-.02em}
.sub{color:var(--ink-2);margin:0;max-width:66ch}
.meta{color:var(--muted);font-size:.86rem;margin-top:.75rem}
.meta a{color:inherit}
code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.88em}
a{color:inherit;text-decoration-color:var(--axis);text-underline-offset:2px}
a:hover{text-decoration-color:var(--ink)}
.card{background:var(--surface);border:1px solid var(--border);border-radius:12px}

.hook{margin:1.5rem 0 0;padding:1rem 1.25rem;border-left:3px solid var(--axis);
  background:var(--surface);border-radius:0 8px 8px 0;font-size:1.05rem}
.hook .who{display:block;font-size:.78rem;color:var(--muted);margin-top:.4rem;
  text-transform:uppercase;letter-spacing:.05em;font-weight:600}

h2{font-size:1.15rem;margin:2.25rem 0 .75rem;letter-spacing:-.01em}
.brief p{margin:0 0 .7rem;color:var(--ink-2);max-width:78ch}
.brief p:last-child{margin:0}
.brief strong{color:var(--ink)}

/* ── The lineup ───────────────────────────────────────────── */
.lineup{padding:.25rem 0;overflow-x:auto}
table.lineup-t{border-collapse:collapse;width:100%;font-size:.92rem}
.lineup-t th,.lineup-t td{text-align:left;padding:.6rem .7rem;border-bottom:1px solid var(--border);vertical-align:top}
.lineup-t th{font-size:.75rem;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);
  font-weight:600;border-bottom:1px solid var(--axis);white-space:nowrap}
.lineup-t tr:last-child td{border-bottom:none}
.lineup-t .mdl{font-weight:600;white-space:nowrap}
.lineup-t td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.lineup-t .hint{display:block;font-size:.68rem;color:var(--muted);white-space:nowrap;
  font-variant-numeric:normal;letter-spacing:.02em}

/* How much of the answer key a column matched, out of twenty-two.
   One hue against a track: this is a magnitude, not an identity, so there is
   nothing here for a second colour to encode. A stacked ok/miss/undecided bar
   was the obvious first idea and is wrong — the good and critical steps sit at
   ΔE 4.1 under deuteranopia, so red beside green in one bar is unreadable for
   a red-green viewer no matter how it is labelled. The other two counts are
   text underneath instead. */
.score{min-width:132px}
.score .val{font-size:1.15rem;font-variant-numeric:tabular-nums;letter-spacing:-.01em}
.score .val .of{font-size:.8rem;color:var(--muted)}
.score .track{height:6px;border-radius:3px;background:var(--sunk);
  border:1px solid var(--border);overflow:hidden;margin:.3rem 0 .25rem}
.score .fill{display:block;height:100%;background:var(--meter);border-radius:3px 0 0 3px}
.score .fill.full{border-radius:3px}
.score .parts{font-size:.7rem;color:var(--muted);white-space:nowrap;font-variant-numeric:normal}
.score .parts .bad{color:var(--critical);font-weight:700}

/* ── Jump strip ──────────────────────────────────────────── */
.jump{position:sticky;top:0;z-index:20;background:var(--plane);
  border-bottom:1px solid var(--border);padding:.5rem 0;margin-top:2rem}
.jump .inner{max-width:1180px;margin:0 auto;padding:0 1.5rem;
  display:flex;flex-wrap:wrap;gap:.3rem;align-items:center}
.jump a{display:inline-block;min-width:2rem;text-align:center;padding:.2rem .35rem;
  font-size:.8rem;font-variant-numeric:tabular-nums;border:1px solid var(--border);
  border-radius:5px;text-decoration:none;background:var(--surface)}
.jump a:hover{border-color:var(--ink)}
.jump a.flagged{border-color:var(--critical);color:var(--critical);font-weight:700}
.jump .lbl{font-size:.75rem;color:var(--muted);text-transform:uppercase;
  letter-spacing:.05em;font-weight:600;margin-right:.4rem}

/* ── One title ───────────────────────────────────────────── */
.row{margin:2rem 0 0;padding:1.25rem;scroll-margin-top:3.5rem}
.rowtop{display:grid;grid-template-columns:280px minmax(0,1fr);gap:1.25rem;align-items:start}
@media(max-width:820px){.rowtop{grid-template-columns:1fr}}
.thumb{display:block;position:relative;border-radius:8px;overflow:hidden;
  border:1px solid var(--border);background:var(--sunk);aspect-ratio:4/3}
.thumb img{display:block;width:100%;height:100%;object-fit:cover}
.thumb .play{position:absolute;inset:auto .5rem .5rem auto;background:rgba(0,0,0,.72);
  color:#fff;font-size:.72rem;font-weight:700;letter-spacing:.04em;padding:.2rem .45rem;
  border-radius:4px;text-transform:uppercase}
.watch{display:inline-block;margin-top:.5rem;font-size:.82rem;color:var(--cool);
  font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-all}
.chan{font-size:.78rem;color:var(--muted);margin:.45rem 0 0}

.rownum{font-size:.75rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);
  display:flex;flex-wrap:wrap;align-items:baseline;gap:.6rem}
/* Which column won this row, since the columns themselves never reorder. */
.rownum .best{color:var(--good);letter-spacing:.03em}
.rownum .best .why{color:var(--muted);font-weight:600;text-transform:none;letter-spacing:0}
.rownum .best.none{color:var(--muted);font-weight:600;text-transform:none;letter-spacing:0;font-style:italic}
.b-best{background:var(--good-bg);color:var(--good)}
.ko{font-size:1.3rem;line-height:1.4;margin:.2rem 0 .5rem;word-break:break-word;
  font-family:"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",system-ui,sans-serif}
.traps{display:flex;flex-wrap:wrap;gap:.3rem;margin:0 0 .7rem}
.trap{font-size:.7rem;letter-spacing:.03em;color:var(--ink-2);background:var(--sunk);
  border:1px solid var(--border);border-radius:999px;padding:.1rem .5rem}
.trap.hard{color:var(--critical);border-color:var(--critical)}

details.key{background:var(--cool-bg);border-radius:8px;padding:.7rem .9rem;font-size:.92rem}
details.key summary{cursor:pointer;font-size:.75rem;font-weight:700;letter-spacing:.05em;
  text-transform:uppercase;color:var(--ink-2)}
details.key p{margin:.6rem 0 0;color:var(--ink);
  font-family:"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",system-ui,sans-serif}

/* ── Answers ─────────────────────────────────────────────── */
.answers{margin-top:1.1rem;border-top:1px solid var(--axis)}
.ans{display:grid;grid-template-columns:190px minmax(0,1fr);gap:1rem;
  padding:.85rem 0;border-bottom:1px solid var(--border)}
.ans:last-child{border-bottom:none}
@media(max-width:820px){.ans{grid-template-columns:1fr;gap:.35rem}}
.ans .who{font-size:.85rem}
.ans .who .nm{font-weight:600;display:flex;align-items:baseline;gap:0;word-break:break-word}
.ans .en{margin:0;font-size:1rem}
.ans .lost{margin:.45rem 0 0;color:var(--ink-2);font-size:.93rem;
  font-family:"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",system-ui,sans-serif}
.ans .lost.none{color:var(--muted);font-style:italic}
.ans .missing{color:var(--muted);font-style:italic;margin:0}

.badge{display:inline-block;font-size:.68rem;font-weight:700;letter-spacing:.05em;
  text-transform:uppercase;border-radius:4px;padding:.1rem .4rem;margin:.35rem .3rem 0 0}
.b-high{background:var(--critical-bg);color:var(--critical)}
.b-medium{background:var(--warn-bg);color:var(--warn)}
.b-low{background:var(--sunk);color:var(--ink-2)}
.b-ok{background:var(--good-bg);color:var(--good)}
.b-miss{background:var(--critical-bg);color:var(--critical)}
.b-read{background:var(--sunk);color:var(--muted)}
.b-unchecked{background:var(--warn-bg);color:var(--warn)}
.b-recovered{background:var(--warn-bg);color:var(--warn)}
.b-drift{background:var(--warn-bg);color:var(--warn)}

.finding{margin:.5rem 0 0;padding:.5rem .75rem;border-left:3px solid var(--critical);
  background:var(--critical-bg);border-radius:0 6px 6px 0;font-size:.9rem}
.finding.praise{border-left-color:var(--good);background:var(--good-bg)}
.finding .tag{font-size:.68rem;font-weight:700;letter-spacing:.05em;text-transform:uppercase;
  color:var(--ink-2);display:block;margin-bottom:.2rem}
.finding p{margin:0}
.finding q{display:block;margin-top:.3rem;color:var(--ink-2);font-style:italic}

.orphans li{margin-bottom:.5rem;color:var(--ink-2)}
.orphans strong{color:var(--ink)}
footer.page{margin-top:3rem;padding-top:1.25rem;border-top:1px solid var(--border);
  color:var(--muted);font-size:.86rem;max-width:78ch}
`;

type Column = {
  entry: ReportEntry;
  rows: Map<number, SalvagedRow>;
  recovered: boolean;
  /** The probe results that describe what this column actually said. */
  traps: ReportTrap[];
  rank: number | null;
  rankNote: string;
};

function buildColumns(
  entries: ReportEntry[],
  titles: ReportAssetTitle[],
  review: ReportReview | null
): Column[] {
  const rankOf = new Map<string, { rank: number; note: string }>();
  if (review) {
    review.ranking.forEach((r, i) => {
      const model = review.blindMap[r.entrant];
      if (model) rankOf.set(model, { rank: i + 1, note: r.note });
    });
  }

  const cols = entries.map((entry) => {
    const salvaged = entry.empty ? [] : salvageRows(entry.raw);
    const placed = rankOf.get(entry.model);
    const recovered = !entry.gate.parsed && salvaged.length > 0;
    return {
      entry,
      rows: alignRows(salvaged, titles),
      recovered,
      traps: recovered ? entry.recoveredTraps : entry.traps,
      rank: placed ? placed.rank : null,
      rankNote: placed && review ? deblind(placed.note, review.blindMap) : "",
    };
  });

  // Judge's order where there is one, best first; alphabetical for anything the
  // review did not cover, and columns that returned nothing at all go last.
  cols.sort((a, b) => {
    if (!!a.entry.empty !== !!b.entry.empty) return a.entry.empty ? 1 : -1;
    if (a.rank !== null && b.rank !== null) return a.rank - b.rank;
    if (a.rank !== null) return -1;
    if (b.rank !== null) return 1;
    return a.entry.model.localeCompare(b.entry.model);
  });

  return cols;
}

export function buildHtml(opts: {
  asset: ReportAsset;
  entries: ReportEntry[];
  review: ReportReview | null;
  generatedAt: Date;
}): string {
  const { asset, entries, review, generatedAt } = opts;
  const titles = asset.titles;

  // Columns, each model's rows lined up against the key, judge's order first.
  const columns = buildColumns(entries, titles, review);
  const byModel = new Map(columns.map((c) => [c.entry.model, c]));

  // ── Findings, attached to rows ──────────────────────────────────────────
  const perRow = new Map<number, Finding[]>();
  const orphans: Finding[] = [];

  /** The judge's own prose, with any blind letter it used swapped for a name. */
  const deblindFinding = (text: string): string =>
    review ? deblind(text, review.blindMap) : text;

  /**
   * Who did best on one title, and on what evidence.
   *
   * The columns hold ONE order for the whole page — the judge's ranking of the
   * round — and that is deliberate: identity must not move between rows, or
   * twenty-two blocks cannot be scanned. The cost is that the model which won a
   * particular row is not the one at the top of it, which is the whole reason
   * this marker exists.
   *
   * The judge ranks the round and never the row, so there is no per-row order to
   * read off. Two things stand in for one, in this order:
   *
   *   1. The judge picked this answer out (`lookAtThis`). It read the Korean and
   *      said so in prose; nothing mechanical here outranks that. It wins even
   *      when the same model also collected a defect on the row, which is
   *      exactly what happened on row 9 — best answer in the field, still not
   *      the whole story.
   *   2. Failing that, matched the answer key, ties going to the judge's overall
   *      ranking, which is the order the columns are already in.
   *
   * And when neither fires, there is no winner and none is invented. On the
   * rows no probe could settle and the judge did not single anyone out, saying
   * "best: whoever happens to be first" would be a ranking made of nothing.
   *
   * **A row that several models got right has no winner, and does not get one.**
   * The first version of this picked the highest-ranked column among the ones
   * that matched, which on nineteen of twenty-two rows crowned the same model —
   * reintroducing as a badge the exact thing the fixed column order was accused
   * of, and on rows where two or three columns were equally right. So a name is
   * printed only where it is singular: the judge's pick, or the sole matcher.
   * Otherwise the header just counts, and the per-answer "matched key" badges
   * carry it from there.
   */
  const answeredCount = columns.filter((c) => !c.entry.empty).length;

  const bestOnRow = (n: number): { model: string | null; label: string; star: boolean } => {
    const praised = (perRow.get(n) ?? []).find((f) => f.kind === "praise" && f.model);
    if (praised?.model) {
      return { model: praised.model, label: "the judge picked this one out", star: true };
    }

    const matched = columns.filter(
      (c) => !c.entry.empty && c.traps.find((x) => x.n === n)?.verdict === "ok"
    );
    if (matched.length === 1) {
      return {
        model: matched[0]!.entry.model,
        label: "the only one to match the answer key",
        star: true,
      };
    }
    if (matched.length > 1) {
      return {
        model: null,
        label: `${matched.length} of ${answeredCount} matched the answer key`,
        star: false,
      };
    }
    return { model: null, label: "no entrant settled this row", star: false };
  };

  const file = (kind: Finding["kind"], entrant: string, what: string, quote: string) => {
    const model = review?.blindMap[entrant] ?? null;
    const finding: Finding = { kind, model, entrant, what, quote };
    const n = rowForFinding({ what, quote }, model ? byModel.get(model)?.rows : undefined, titles);
    if (n === null) {
      orphans.push(finding);
      return;
    }
    const list = perRow.get(n) ?? [];
    list.push(finding);
    perRow.set(n, list);
  };

  if (review) {
    for (const p of review.lookAtThis) file("praise", p.entrant, p.why, p.quote);
    for (const f of review.faceplants) file("faceplant", f.entrant, f.what, f.quote);
    for (const d of review.defects) file("defect", d.entrant, d.what, d.quote);
  }

  const h: string[] = [];

  // ── Header ──────────────────────────────────────────────────────────────
  h.push(`<div class="wrap">`);
  h.push(`<header class="page">`);
  h.push(`<h1>What the Korean title actually says</h1>`);
  h.push(
    `<p class="sub">Twenty-two real Korean YouTube titles, each one shown with the video it came ` +
      `from and what every model in the round said it means. Open a thumbnail to see the title in ` +
      `the wild; the answer key under each one is the crib, not the models' input.</p>`
  );
  if (review?.hookLine) {
    h.push(
      `<p class="hook">${esc(review.hookLine)}` +
        `<span class="who">the judge — ${esc(shortModel(review.judgeModel))}</span></p>`
    );
  }
  const answered = columns.filter((c) => !c.entry.empty);
  h.push(
    `<p class="meta">Answer key v${esc(asset.forVersion ?? "?")}` +
      (asset.harvested ? ` · titles harvested ${esc(asset.harvested)}` : "") +
      ` · ${answered.length} model${answered.length === 1 ? "" : "s"}` +
      (review ? ` · review <code>${esc(review.id)}</code>` : " · no round review folded in") +
      ` · generated ${generatedAt.toISOString().slice(0, 16).replace("T", " ")}Z</p>`
  );
  h.push(`</header>`);

  // ── The judge's read on the round ───────────────────────────────────────
  if (review) {
    h.push(`<h2>How the round went</h2>`);
    h.push(`<div class="card brief" style="padding:1.1rem 1.25rem">`);
    h.push(`<p>${esc(deblind(review.howItWent, review.blindMap))}</p>`);
    if (review.blindSpot) {
      h.push(`<p><strong>What the judge could not check:</strong> ${esc(deblind(review.blindSpot, review.blindMap))}</p>`);
    }
    h.push(`</div>`);
  }

  // ── The lineup ──────────────────────────────────────────────────────────
  h.push(`<h2>The entrants</h2>`);
  h.push(`<div class="card lineup" style="padding:.4rem 1rem">`);
  h.push(`<table class="lineup-t"><thead><tr>`);
  h.push(
    `<th>Model</th><th>Envelope</th><th>Matched the<br>answer key</th>` +
      `<th class="num">Confident<br>inventions</th>` +
      `<th class="num">High, but<br>unchecked</th>`
  );
  h.push(`<th>${review ? "What the judge said" : "Run"}</th>`);
  h.push(`</tr></thead><tbody>`);
  for (const c of columns) {
    const g = c.entry.gate;
    const confidentMisses = c.traps.filter(
      (t) => t.verdict === "MISS" && t.confidence === "high"
    ).length;
    // The probes only fire MISS on a wrong reading the answer key anticipated,
    // so a confident invention the key has no signature for lands here instead.
    // This is the column that reconciles a count of one with a judge naming
    // three: it is where the other two are.
    const unchecked = c.traps.filter(
      (t) => t.verdict === "read" && t.confidence === "high"
    ).length;
    // A dash only where there is genuinely nothing to count: no answer at all,
    // or a broken envelope nothing could be recovered from.
    const countable = !c.entry.empty && (c.entry.gate.parsed || c.recovered);

    // The one absolute figure on this page. The judge's ranking is ordinal and
    // nothing else — there is no score field anywhere in its output schema — so
    // the order alone cannot tell "good" from "least worst". This is measured
    // against a fixed answer key rather than against the other entrants, which
    // is what makes it worth a column.
    const matched = c.traps.filter((t) => t.verdict === "ok").length;
    const missed = c.traps.filter((t) => t.verdict === "MISS").length;
    const undecided = c.traps.filter((t) => t.verdict === "read").length;
    const pct = titles.length ? Math.round((matched / titles.length) * 100) : 0;
    const score = countable
      ? `<div class="score"><div class="val">${matched}<span class="of"> / ${titles.length}</span></div>` +
        `<div class="track"><span class="fill${matched === titles.length ? " full" : ""}" ` +
        `style="width:${pct}%"></span></div>` +
        `<div class="parts">${missed ? `<span class="bad">${missed} wrong</span> · ` : ""}` +
        `${undecided} undecided</div></div>`
      : `<span class="badge b-read">nothing to score</span>`;
    let envelope: string;
    if (c.entry.empty) envelope = `<span class="badge b-miss">no answer</span>`;
    else if (g.clean) envelope = `<span class="badge b-ok">clean</span>`;
    else if (!g.parsed)
      envelope =
        `<span class="badge b-miss">invalid JSON</span>` +
        (c.recovered
          ? `<span class="badge b-recovered">${c.rows.size}/${titles.length} recovered</span>`
          : "");
    else envelope = `<span class="badge b-drift">${esc(gateBits(g, titles.length))}</span>`;
    if (g.origDrift.length) {
      envelope += `<span class="badge b-drift">${g.origDrift.length} orig mis-copied</span>`;
    }
    h.push(
      `<tr><td class="mdl">` +
        `${esc(shortModel(c.entry.model))}</td>` +
        `<td>${envelope}</td>` +
        `<td>${score}</td>` +
        `<td class="num">${countable ? confidentMisses : "—"}` +
        (countable && c.recovered ? `<span class="hint">from recovered text</span>` : "") +
        `</td>` +
        `<td class="num">${countable ? unchecked : "—"}</td>` +
        `<td>${c.rankNote ? esc(c.rankNote) : `<code>${esc(c.entry.run)}</code>`}</td></tr>`
    );
  }
  h.push(`</tbody></table></div>`);
  h.push(
    `<p class="meta"><strong>The judge does not grade.</strong> Its output schema has no score field ` +
      `of any kind — it returns the entrants in an order, best first, with one line each, and that ` +
      `order is the whole of its verdict. An order cannot tell you whether the winner was good or ` +
      `merely least bad, which is what <strong>Matched the answer key</strong> is for: it counts ` +
      `rows against a fixed key rather than against the other entrants, so it means the same thing ` +
      `in a strong round and a weak one. Read it as a <em>floor</em>. The probes only fire where the ` +
      `key wrote a signature, so an undecided row is undecided and not wrong — a model can be right ` +
      `on it and score nothing. Nothing here is written back to the run's score.</p>` +
      `<p class="meta">Ordered as the judge ranked them, best first. <strong>Confident inventions</strong> ` +
      `counts rows the answer key scored wrong <em>and</em> the model marked <code>high</code> — the ` +
      `worst cell in the scheme. <strong>High, but unchecked</strong> counts rows it marked ` +
      `<code>high</code> that the key has no signature for either way; the probes only fire on a ` +
      `wrong reading someone anticipated, so a confident invention on a row nobody wrote a trap for ` +
      `lands in the second column rather than the first. That is why the judge can name three ` +
      `inventions where the first column says one — read the two together, and the rows themselves ` +
      `below. For a column whose JSON did not parse the probes were re-run over the recovered rows: ` +
      `the checker's own run had no rows to read and scored all twenty-two absent, which is a fact ` +
      `about the envelope and not about the Korean. A dash means nothing to count at all.</p>`
  );

  // ── Findings that did not land on a row ─────────────────────────────────
  if (orphans.length) {
    h.push(`<h2>Judge findings that are not about one row</h2>`);
    h.push(`<div class="card" style="padding:1rem 1.25rem"><ul class="orphans">`);
    for (const f of orphans) {
      h.push(
        `<li><strong>${esc(f.model ? shortModel(f.model) : `Entrant ${f.entrant}`)}</strong> — ` +
          `${esc(deblindFinding(f.what))}${f.quote ? ` <q>${esc(f.quote)}</q>` : ""}</li>`
      );
    }
    h.push(`</ul></div>`);
  }

  h.push(`</div>`); // /wrap

  // ── Jump strip ──────────────────────────────────────────────────────────
  h.push(`<nav class="jump"><div class="inner"><span class="lbl">Titles</span>`);
  for (const t of titles) {
    const flagged = (perRow.get(t.n) ?? []).some((f) => f.kind !== "praise");
    h.push(`<a href="#row-${t.n}"${flagged ? ` class="flagged"` : ""}>${t.n}</a>`);
  }
  h.push(`</div></nav>`);

  h.push(`<div class="wrap">`);

  // ── One block per title ─────────────────────────────────────────────────
  for (const t of titles) {
    h.push(`<article class="card row" id="row-${t.n}">`);
    h.push(`<div class="rowtop">`);

    h.push(`<div>`);
    h.push(
      `<a class="thumb" href="${esc(t.url)}" target="_blank" rel="noopener">` +
        `<img src="https://i.ytimg.com/vi/${esc(t.id)}/hqdefault.jpg" loading="lazy" ` +
        `referrerpolicy="no-referrer" alt="Thumbnail of ${esc(t.id)}">` +
        `<span class="play">Watch ↗</span></a>`
    );
    h.push(
      `<a class="watch" href="${esc(t.url)}" target="_blank" rel="noopener">youtube.com/watch?v=${esc(t.id)}</a>`
    );
    if (t.channel || t.published) {
      h.push(
        `<p class="chan">${esc(t.channel ?? "")}${t.channel && t.published ? " · " : ""}${esc(t.published ?? "")}</p>`
      );
    }
    h.push(`</div>`);

    h.push(`<div>`);
    const best = bestOnRow(t.n);
    h.push(
      `<div class="rownum">Row ${t.n}` +
        (best.star && best.model
          ? `<span class="best">★ ${esc(shortModel(best.model))}` +
            `<span class="why"> — ${esc(best.label)}</span></span>`
          : `<span class="best none">${esc(best.label)}</span>`) +
        `</div>`
    );
    h.push(`<h3 class="ko">${esc(t.title)}</h3>`);
    if (t.traps.length) {
      h.push(`<div class="traps">`);
      for (const trap of t.traps) {
        const hard = trap === "hardest-row";
        h.push(`<span class="trap${hard ? " hard" : ""}">${esc(trap)}</span>`);
      }
      h.push(`</div>`);
    }
    h.push(
      `<details class="key" open><summary>What a Korean viewer gets — the answer key</summary>` +
        `<p>${esc(t.note)}</p></details>`
    );
    h.push(`</div>`);
    h.push(`</div>`); // /rowtop

    // ── Every model on this row ───────────────────────────────────────────
    h.push(`<div class="answers">`);
    for (const c of columns) {
      h.push(`<div class="ans">`);
      h.push(`<div class="who">`);
      h.push(
        `<span class="nm">` +
            `${esc(shortModel(c.entry.model))}</span>`
      );
      if (best.star && best.model === c.entry.model) {
        h.push(`<span class="badge b-best">★ best here</span>`);
      }

      const row = c.rows.get(t.n);
      const trap = c.traps.find((x) => x.n === t.n);

      if (row?.confidence) {
        const cls = ["high", "medium", "low"].includes(row.confidence) ? row.confidence : "low";
        h.push(`<span class="badge b-${cls}">${esc(row.confidence)}</span>`);
      }
      // For a recovered column these are the probes re-run over the recovered
      // rows; the checker's own would all read "row absent", which would be a
      // lie sitting next to the text it is absent from.
      if (trap && !c.entry.empty) {
        if (trap.verdict === "ok") h.push(`<span class="badge b-ok">matched key</span>`);
        else if (trap.verdict === "MISS") h.push(`<span class="badge b-miss">miss</span>`);
        // Confident on a row the key cannot settle. Not a mark against the
        // model — a mark against reading the summary count as the whole story.
        else if (trap.confidence === "high")
          h.push(`<span class="badge b-unchecked">high, unchecked</span>`);
        else h.push(`<span class="badge b-read">needs a human</span>`);
      }
      if (c.recovered) h.push(`<span class="badge b-recovered">recovered</span>`);
      if (row && row.orig !== null && row.orig !== t.title) {
        h.push(`<span class="badge b-drift">orig mis-copied</span>`);
      }
      if (row && row.echoedId !== t.id) {
        h.push(`<span class="badge b-drift">id: ${esc(row.echoedId.slice(0, 24))}</span>`);
      }
      h.push(`</div>`);

      h.push(`<div>`);
      if (c.entry.empty) {
        h.push(`<p class="missing">${esc(c.entry.empty)}</p>`);
      } else if (!row) {
        h.push(`<p class="missing">No row for this title in the response.</p>`);
      } else {
        h.push(`<p class="en">${esc(row.en)}</p>`);
        h.push(
          row.getsLost.trim()
            ? `<p class="lost">${esc(row.getsLost)}</p>`
            : `<p class="lost none">Nothing flagged as lost.</p>`
        );
      }

      for (const f of perRow.get(t.n) ?? []) {
        if (f.model !== c.entry.model) continue;
        const cls = f.kind === "praise" ? "finding praise" : "finding";
        const tag =
          f.kind === "praise" ? "The judge picked this out" : f.kind === "faceplant" ? "Faceplant" : "Judge finding";
        h.push(
          `<div class="${cls}"><span class="tag">${tag}</span><p>${esc(deblindFinding(f.what))}</p>` +
            (f.quote ? `<q>${esc(f.quote)}</q>` : "") +
            `</div>`
        );
      }
      h.push(`</div>`);
      h.push(`</div>`); // /ans
    }
    h.push(`</div>`); // /answers
    h.push(`</article>`);
  }

  // ── Footer ──────────────────────────────────────────────────────────────
  h.push(`<footer class="page">`);
  h.push(
    `<p>Answers come straight out of each run's response. Where a response is not valid JSON its ` +
      `rows were recovered by scanning the raw text for the five keys the prompt asked for; those ` +
      `columns are marked <span class="badge b-recovered">recovered</span> and their probe verdicts ` +
      `are withheld. The checker's own verdict on those columns — a broken envelope — stands.</p>`
  );
  h.push(
    `<p>The answer key under each title is <code>challenge-defs/assets/korean-titles.json</code>. ` +
      `No model was shown any of it. Where Korean sources disagree the note says so rather than ` +
      `asserting, so read it as the crib it is and not as a verdict.</p>`
  );
  h.push(`</footer>`);
  h.push(`</div>`); // /wrap

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>What the Korean title actually says — results</title>
<style>${STYLE}</style>
</head>
<body>
${h.join("\n")}
</body>
</html>
`;
}

function gateBits(g: ReportGate, expected: number): string {
  const bits: string[] = [];
  if (g.rowCount !== expected) bits.push(`${g.rowCount}/${expected} rows`);
  if (!g.idsInOrder) bits.push(`ids reordered`);
  if (g.missing.length) bits.push(`${g.missing.length} missing`);
  return bits.length ? bits.join(", ") : "readable";
}

export function writeReport(opts: {
  asset: ReportAsset;
  entries: ReportEntry[];
  review: ReportReview | null;
  outPath: string;
}): { path: string; backup: string | null } {
  const html = buildHtml({
    asset: opts.asset,
    entries: opts.entries,
    review: opts.review,
    generatedAt: new Date(),
  });
  fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });
  const backup = backupExisting(opts.outPath);
  fs.writeFileSync(opts.outPath, html, "utf8");
  return { path: opts.outPath, backup };
}
