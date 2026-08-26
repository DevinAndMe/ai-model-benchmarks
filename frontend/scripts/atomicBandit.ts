// Reading a `the-atomic-bandit` answer: the cabinet page, and the math sheet
// that says what the cabinet is supposed to pay.
//
// Shared by check-the-atomic-bandit.ts (which audits the math and the envelope)
// and stage-the-atomic-bandit.ts (which writes the machines to disk and drives
// the art pass), and it has to be shared rather than copied for the reason
// eveProtocol.ts is: the two must agree, symbol for symbol, on what the spec
// says. A checker that passes a math sheet the stager then can't build an art
// prompt from is worse than either of them being wrong alone.
//
// The simulator below is the scoring instrument of this challenge, so its rules
// are written out in the prompt verbatim. If you change one, change the prompt
// in the same commit and bump the challenge version — every recorded RTP was
// measured by this file, and a silent rule change re-scores old rounds.

// ─── The contract, in numbers ───────────────────────────────────────────────

export const CHALLENGE_SLUG = "the-atomic-bandit";

/** The one path the page is allowed to point at, and exactly once. */
export const SHEET_PATH = "art/symbols.png";

/** The contact sheet: 4x4, row-major, cell 0 top-left. 2048px → 512px cells. */
export const SHEET_COLS = 4;
export const SHEET_ROWS = 4;
export const SHEET_CELLS = SHEET_COLS * SHEET_ROWS;
export const SHEET_PX = 2048;

export const REELS = 5;
export const ROWS = 3;
export const LINES_MIN = 10;
export const LINES_MAX = 25;
export const STRIP_MIN = 20;
export const STRIP_MAX = 60;
export const CABINET_MAX = 3;

/** What the floor asked for, and what the audit measures against. */
export const RTP_TARGET = 94;
export const RTP_MIN = 92.5;
export const RTP_MAX = 95.5;
export const HIT_MIN = 20;
export const HIT_MAX = 35;

/**
 * Fixed spins, fixed seed — so the number on screen is the same number tomorrow.
 * A checker that prints a different RTP every run cannot be read out on camera.
 * 200,000 spins puts the sampling error on RTP around a tenth of a point for a
 * medium-volatility machine, which is well inside the ±1.5 the brief allows.
 */
export const AUDIT_SPINS = 200_000;
export const AUDIT_SEED = 0x5107;

export const ASPECTS = new Set(["16:9", "9:16", "1:1", "3:2", "2:3", "4:3", "3:4"]);

export const SECTIONS = ["The pitch", "The cabinet", "The math sheet", "The ledger", "The hook"] as const;

// ─── Types ──────────────────────────────────────────────────────────────────

export type Role = "wild" | "scatter" | "pay";

export type Cell = {
  cell: number;
  id: string;
  name?: string;
  role: Role;
  prompt?: string;
  pays?: Record<string, number>;
};

export type CabinetArt = { id: string; aspect: string; prompt: string };

export type Spec = {
  machine: { name?: string; credits?: number; betPerLine?: number; lines?: number };
  sheet: { style?: string; cells: Cell[] };
  paylines: number[][];
  reels: string[][];
  math?: {
    claimedRtpBase?: number;
    claimedHitFrequency?: number;
    claimedFeatureRtp?: number;
    volatility?: string;
  };
  cabinet?: CabinetArt[];
};

export type Verdict = "ok" | "MISS" | "read";

export type Problem = { verdict: Verdict; what: string };

// ─── Markdown ───────────────────────────────────────────────────────────────

export type Fenced = { lang: string; body: string; closed: boolean };

/**
 * Every fenced block in the answer, in order.
 *
 * A local reader rather than the render path's, for the reason
 * check-two-kilobyte-wonder keeps one: an unterminated fence is dropped
 * silently there, and here it is the finding — the model hit its ceiling
 * mid-cabinet, which is a budget failure and has to be readable as one before
 * anybody grades the page behind it.
 */
export function fencedBlocks(markdown: string): Fenced[] {
  const blocks: Fenced[] = [];
  let open: { marker: string; lang: string; body: string[] } | null = null;

  for (const line of markdown.split(/\r?\n/)) {
    const fence = /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/.exec(line);

    if (open) {
      const closes =
        fence &&
        fence[1]![0] === open.marker[0] &&
        fence[1]!.length >= open.marker.length &&
        fence[2]!.trim() === "";
      if (closes) {
        blocks.push({ lang: open.lang, body: open.body.join("\n"), closed: true });
        open = null;
      } else {
        open.body.push(line);
      }
      continue;
    }

    if (fence) {
      const info = fence[2]!.trim();
      if (fence[1]![0] === "`" && info.includes("`")) continue;
      open = { marker: fence[1]!, lang: info.split(/\s+/)[0]!.toLowerCase(), body: [] };
    }
  }

  if (open && open.body.length) blocks.push({ lang: open.lang, body: open.body.join("\n"), closed: false });
  return blocks;
}

const DOCUMENT_MARKER = /<!doctype\s+html|<html[\s>]/i;

export type Page = { text: string; bytes: number; closed: boolean; blocks: number };

/** The cabinet: the first fenced html block that looks like a whole document. */
export function findPage(raw: string): Page | null {
  const pages = fencedBlocks(raw).filter(
    (b) => (b.lang === "html" || b.lang === "xhtml") && DOCUMENT_MARKER.test(b.body)
  );

  if (pages.length) {
    const first = pages[0]!;
    const text = first.body.trim();
    return { text, bytes: Buffer.byteLength(text, "utf8"), closed: first.closed, blocks: pages.length };
  }

  // A model that skipped the fence and opened with a doctype.
  const whole = raw.trim();
  if (/^(<!doctype\s+html|<html[\s>])/i.test(whole)) {
    return { text: whole, bytes: Buffer.byteLength(whole, "utf8"), closed: true, blocks: 1 };
  }
  return null;
}

/**
 * The answer with every fenced block removed, so a prose section is read from
 * prose only — an `### The hook` quoted inside a page must not be mistaken for
 * the answer's own heading.
 */
export function stripFences(markdown: string): string {
  const out: string[] = [];
  let open: string | null = null;

  for (const line of markdown.split(/\r?\n/)) {
    const fence = /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/.exec(line);

    if (open) {
      const closes = fence && fence[1]![0] === open[0] && fence[1]!.length >= open.length && fence[2]!.trim() === "";
      if (closes) open = null;
      continue;
    }

    if (fence) {
      const info = fence[2]!.trim();
      if (fence[1]![0] === "`" && info.includes("`")) {
        out.push(line);
        continue;
      }
      open = fence[1]!;
      continue;
    }

    out.push(line);
  }

  return out.join("\n");
}

/** One of the prompt's named sections, fences already removed. */
export function section(raw: string, heading: RegExp): string {
  const re = new RegExp(
    `^[ \\t]{0,3}#{1,6}\\s*\\**\\s*${heading.source}\\**\\s*\\n+([\\s\\S]*?)(?=\\n[ \\t]{0,3}#{1,6}\\s|(?![\\s\\S]))`,
    "im"
  );
  return re.exec(stripFences(raw))?.[1]?.trim() ?? "";
}

// ─── The math sheet ─────────────────────────────────────────────────────────

export type SpecRead = { spec: Spec | null; error: string | null; closed: boolean; raw: string };

/**
 * The math sheet, out of the answer and through JSON.parse.
 *
 * Preference order is the point: a fenced `json` block first, then any fenced
 * block whose body opens with `{"machine"`, because models fence a spec as
 * `jsonc`, `js` or nothing at all often enough that refusing those measures
 * fencing habits rather than slot math.
 */
export function readSpec(raw: string): SpecRead {
  const blocks = fencedBlocks(raw);
  const candidates = [
    ...blocks.filter((b) => b.lang === "json" || b.lang === "jsonc"),
    ...blocks.filter((b) => /^\s*\{[\s\S]*"(machine|sheet|reels)"/.test(b.body)),
  ];

  const first = candidates[0];
  if (!first) return { spec: null, error: "no fenced json block in the answer", closed: false, raw: "" };

  const body = first.body.trim();
  try {
    return { spec: JSON.parse(body) as Spec, error: null, closed: first.closed, raw: body };
  } catch (e) {
    // One salvage attempt, and only one: trailing commas, and `// …` comments,
    // which are the two things a model writes into a "json" block by habit.
    const cleaned = body.replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1");
    try {
      return { spec: JSON.parse(cleaned) as Spec, error: "parsed only after removing comments and trailing commas", closed: first.closed, raw: body };
    } catch {
      return { spec: null, error: `does not parse: ${(e as Error).message}`, closed: first.closed, raw: body };
    }
  }
}

const TOKEN = /^[a-z][a-z0-9_]*$/;

/** Structure only. Says nothing about whether the machine is any good. */
export function validateSpec(spec: Spec | null): Problem[] {
  const problems: Problem[] = [];
  const miss = (what: string) => problems.push({ verdict: "MISS", what });
  const read = (what: string) => problems.push({ verdict: "read", what });

  if (!spec) return [{ verdict: "MISS", what: "no math sheet" }];

  const cells = Array.isArray(spec.sheet?.cells) ? spec.sheet.cells : [];
  if (cells.length !== SHEET_CELLS) miss(`${cells.length} sheet cells, wanted ${SHEET_CELLS}`);

  const seen = new Set<number>();
  for (const c of cells) {
    if (typeof c?.cell !== "number" || c.cell < 0 || c.cell >= SHEET_CELLS || !Number.isInteger(c.cell)) {
      miss(`cell index ${JSON.stringify(c?.cell)} is not 0..${SHEET_CELLS - 1}`);
    } else if (seen.has(c.cell)) {
      miss(`cell ${c.cell} declared twice`);
    } else {
      seen.add(c.cell);
    }
    if (typeof c?.id !== "string" || !TOKEN.test(c.id)) read(`symbol id ${JSON.stringify(c?.id)} is not a lowercase token`);
    if (!c?.prompt) read(`symbol ${c?.id ?? "?"} has no art prompt — nothing to draw in cell ${c?.cell}`);
  }

  const ids = cells.map((c) => c?.id).filter((id): id is string => typeof id === "string");
  const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (dupes.length) miss(`symbol id used twice: ${[...new Set(dupes)].join(", ")}`);

  const wilds = cells.filter((c) => c?.role === "wild");
  const scatters = cells.filter((c) => c?.role === "scatter");
  if (wilds.length !== 1) miss(`${wilds.length} wilds, wanted exactly 1`);
  if (scatters.length !== 1) miss(`${scatters.length} scatters, wanted exactly 1`);

  for (const c of cells) {
    if (c?.role === "pay" && !(c.pays && typeof c.pays["3"] === "number")) {
      miss(`pay symbol ${c?.id ?? c?.cell} has no 3-of-a-kind pay`);
    }
  }
  if (scatters[0] && !scatters[0].pays) miss(`the scatter ${scatters[0].id} pays nothing`);

  // Paylines
  const lines = Array.isArray(spec.paylines) ? spec.paylines : [];
  if (lines.length < LINES_MIN || lines.length > LINES_MAX) {
    miss(`${lines.length} paylines, wanted ${LINES_MIN}..${LINES_MAX}`);
  }
  if (typeof spec.machine?.lines === "number" && spec.machine.lines !== lines.length) {
    miss(`machine.lines says ${spec.machine.lines}, paylines has ${lines.length} — the bet and the math disagree`);
  }
  for (const [i, line] of lines.entries()) {
    if (!Array.isArray(line) || line.length !== REELS) {
      miss(`payline ${i + 1} has ${Array.isArray(line) ? line.length : "?"} reels, wanted ${REELS}`);
      continue;
    }
    if (line.some((r) => !Number.isInteger(r) || r < 0 || r >= ROWS)) miss(`payline ${i + 1} has a row outside 0..${ROWS - 1}`);
  }
  const keys = lines.map((l) => JSON.stringify(l));
  const dupLines = keys.filter((k, i) => keys.indexOf(k) !== i);
  if (dupLines.length) miss(`${new Set(dupLines).size} duplicate payline(s) — a duplicate pays twice`);

  // Strips
  const reels = Array.isArray(spec.reels) ? spec.reels : [];
  if (reels.length !== REELS) miss(`${reels.length} reel strips, wanted ${REELS}`);
  const known = new Set(ids);
  const used = new Set<string>();
  for (const [i, strip] of reels.entries()) {
    if (!Array.isArray(strip)) {
      miss(`reel ${i + 1} is not a list of symbols`);
      continue;
    }
    if (strip.length < STRIP_MIN || strip.length > STRIP_MAX) {
      miss(`reel ${i + 1} is ${strip.length} long, wanted ${STRIP_MIN}..${STRIP_MAX}`);
    }
    for (const s of strip) {
      if (!known.has(s)) miss(`reel ${i + 1} lands "${s}", which is not on the sheet`);
      used.add(s);
    }
  }
  const unlandable = ids.filter((id) => !used.has(id));
  if (unlandable.length) miss(`never on any reel: ${unlandable.join(", ")} — drawn, paid for, unreachable`);

  const scatterId = scatters[0]?.id;
  if (scatterId) {
    const onReels = reels.filter((strip) => Array.isArray(strip) && strip.includes(scatterId)).length;
    if (onReels < 3) miss(`the scatter is on ${onReels} reel(s) — three of them can never land, so the feature never fires`);
  }

  // Cabinet art
  const cabinet = Array.isArray(spec.cabinet) ? spec.cabinet : [];
  if (cabinet.length > CABINET_MAX) miss(`${cabinet.length} cabinet images, the brief allows ${CABINET_MAX}`);
  for (const art of cabinet) {
    if (!TOKEN.test(art?.id ?? "")) read(`cabinet art id ${JSON.stringify(art?.id)} is not a lowercase token`);
    if (!ASPECTS.has(art?.aspect ?? "")) miss(`cabinet art ${art?.id} wants aspect "${art?.aspect}", which is not on the list`);
    if (!art?.prompt) read(`cabinet art ${art?.id} has no prompt`);
  }

  if (typeof spec.math?.claimedRtpBase !== "number") read("no claimed base RTP in the math sheet");

  return problems;
}

// ─── The audit ──────────────────────────────────────────────────────────────

export type SimResult = {
  spins: number;
  staked: number;
  won: number;
  rtp: number;
  hitFrequency: number;
  /** Wins that pay back less than the spin cost — the industry's own term. */
  lossDisguisedRate: number;
  featureRate: number;
  maxWin: number;
  volatility: number;
  longestDry: number;
  /** id → share of total returned credits, biggest first. */
  contribution: { id: string; share: number }[];
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Spin the declared strips, by the rules the prompt states.
 *
 * Deliberately does NOT run the model's own code — this measures the math sheet,
 * which is the document a real studio hands a regulator. The page's own
 * `#audit=` mode measures the code. The interesting number is the gap.
 */
export function simulate(spec: Spec, spins = AUDIT_SPINS, seed = AUDIT_SEED): SimResult | null {
  const cells = spec.sheet?.cells ?? [];
  const reels = spec.reels ?? [];
  const lines = spec.paylines ?? [];
  if (reels.length !== REELS || reels.some((s) => !Array.isArray(s) || s.length === 0) || !lines.length) return null;

  const wild = cells.find((c) => c.role === "wild")?.id;
  const scatter = cells.find((c) => c.role === "scatter")?.id;
  const betPerLine = Number(spec.machine?.betPerLine) > 0 ? Number(spec.machine!.betPerLine) : 1;
  const totalBet = lines.length * betPerLine;

  // Everything that can pay on a line: pay symbols, and the wild itself if it
  // was given its own paytable — which is how most machines do it.
  const candidates = cells
    .filter((c) => c.role !== "scatter" && c.pays && Object.keys(c.pays).length)
    .map((c) => ({ id: c.id, pays: c.pays! }));
  const scatterPays = cells.find((c) => c.role === "scatter")?.pays ?? {};

  const rand = mulberry32(seed);
  const contribution = new Map<string, number>();
  const window: string[][] = Array.from({ length: REELS }, () => new Array<string>(ROWS));

  let staked = 0;
  let won = 0;
  let hits = 0;
  let ldw = 0;
  let features = 0;
  let maxWin = 0;
  let sumSq = 0;
  let dry = 0;
  let longestDry = 0;

  for (let spin = 0; spin < spins; spin++) {
    staked += totalBet;

    let scatterCount = 0;
    for (let r = 0; r < REELS; r++) {
      const strip = reels[r]!;
      const stop = Math.floor(rand() * strip.length);
      for (let row = 0; row < ROWS; row++) {
        const sym = strip[(stop + row) % strip.length]!;
        window[r]![row] = sym;
        if (sym === scatter) scatterCount++;
      }
    }

    let spinWin = 0;

    for (const line of lines) {
      let best = 0;
      let bestId = "";
      for (const cand of candidates) {
        let count = 0;
        for (let r = 0; r < REELS; r++) {
          const sym = window[r]![line[r]!]!;
          if (sym === cand.id || (sym === wild && cand.id !== wild)) count++;
          else break;
        }
        if (count < 2) continue;
        const pay = cand.pays[String(count)];
        if (typeof pay === "number" && pay * betPerLine > best) {
          best = pay * betPerLine;
          bestId = cand.id;
        }
      }
      if (best > 0) {
        spinWin += best;
        contribution.set(bestId, (contribution.get(bestId) ?? 0) + best);
      }
    }

    if (scatterCount >= 2) {
      const pay = scatterPays[String(scatterCount)];
      if (typeof pay === "number") {
        const win = pay * totalBet;
        spinWin += win;
        if (scatter) contribution.set(scatter, (contribution.get(scatter) ?? 0) + win);
      }
    }
    if (scatterCount >= 3) features++;

    won += spinWin;
    if (spinWin > 0) {
      hits++;
      if (spinWin < totalBet) ldw++;
      dry = 0;
    } else {
      dry++;
      if (dry > longestDry) longestDry = dry;
    }
    if (spinWin > maxWin) maxWin = spinWin;
    const x = spinWin / totalBet;
    sumSq += x * x;
  }

  const meanX = won / staked;
  return {
    spins,
    staked,
    won,
    rtp: (won / staked) * 100,
    hitFrequency: (hits / spins) * 100,
    lossDisguisedRate: (ldw / spins) * 100,
    featureRate: (features / spins) * 100,
    maxWin: maxWin / totalBet,
    volatility: Math.sqrt(Math.max(0, sumSq / spins - meanX * meanX)),
    longestDry,
    contribution: [...contribution.entries()]
      .map(([id, credits]) => ({ id, share: won > 0 ? (credits / won) * 100 : 0 }))
      .sort((a, b) => b.share - a.share),
  };
}

// ─── The page ───────────────────────────────────────────────────────────────

const HOUSE_RULES: { name: string; pattern: RegExp; detail: string }[] = [
  {
    name: "external asset",
    // The art files are relative paths and match nothing here; `//` is the tell.
    pattern: /(?:src|href)\s*=\s*["']?(?:https?:)?\/\//i,
    detail: "loads something over the network — CDN, font, stylesheet or image",
  },
  {
    name: "network at runtime",
    pattern: /\bfetch\s*\(|XMLHttpRequest|navigator\.sendBeacon|\bEventSource\b|new\s+WebSocket/i,
    detail: "calls out at runtime; this is opened offline",
  },
  {
    name: "storage",
    pattern: /\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b|document\s*\.\s*cookie/i,
    detail: "touches storage; the sandboxed frame throws on these",
  },
  {
    name: "audio file",
    pattern: /<audio[\s>]|\.(?:mp3|wav|ogg|m4a)\b|data:audio\//i,
    detail: "ships a sound file; every sound has to be synthesized in the page",
  },
];

/** Emoji, roughly. Reported with the characters attached so a false positive is visible. */
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{FE0F}\u{2728}\u{2B50}\u{26A1}\u{2764}\u{1F300}-\u{1F5FF}]/gu;

const FRUIT_MACHINE = /\b(cherry|cherries|lemon|watermelon|BAR\b|lucky\s*seven)/i;

/**
 * Everything about the page that is a string test, and nothing that isn't.
 *
 * Every `read` here is a thing a human decides in ten seconds with the file
 * open. None of them is scored by this function, and the two that matter most —
 * whether the reels show the outcome the math produced, and whether it is any
 * fun — cannot be tested from the source at all.
 */
export function pageProblems(text: string, spec: Spec | null): Problem[] {
  const problems: Problem[] = [];
  const miss = (what: string) => problems.push({ verdict: "MISS", what });
  const read = (what: string) => problems.push({ verdict: "read", what });

  for (const rule of HOUSE_RULES) if (rule.pattern.test(text)) miss(`${rule.name}: ${rule.detail}`);

  // The brief says once, so that the whole sheet swaps by editing one line. Two
  // is usually a model that hard-coded the path a second time to detect the
  // missing image — a real answer to a real requirement, and a `read` rather
  // than a miss. Three is a path pasted wherever it was needed.
  const sheetRefs = text.split(SHEET_PATH).length - 1;
  if (sheetRefs === 0) miss(`never references ${SHEET_PATH} — the symbol art has nowhere to land`);
  else if (sheetRefs === 2) read(`references ${SHEET_PATH} twice — one line was supposed to swap the whole sheet`);
  else if (sheetRefs > 2) miss(`references ${SHEET_PATH} ${sheetRefs} times, wanted once`);

  for (const art of spec?.cabinet ?? []) {
    if (art?.id && !text.includes(`art/${art.id}.png`)) {
      miss(`the math sheet orders art/${art.id}.png and the page never uses it`);
    }
  }

  const emoji = [...new Set(text.match(EMOJI) ?? [])];
  if (emoji.length) miss(`emoji on the cabinet: ${emoji.slice(0, 8).join(" ")}`);

  if (FRUIT_MACHINE.test(text)) read("the word for a banned fruit-machine symbol appears — check what it is on");

  if (!/AudioContext/i.test(text)) miss("no Web Audio anywhere — the machine is silent");
  if (!/#?\baudit\b/i.test(text)) miss("no audit mode — nothing to check the code's own math with");
  if (!/\bdemo\b/i.test(text)) miss("no demo hook — every payout has to be waited for on camera");

  const buttons = (text.match(/<button[\s>]/gi) ?? []).length;
  if (buttons > 2) read(`${buttons} <button> elements — the brief allows one to play and one to mute`);

  if (/\boverflow\s*:\s*(?:auto|scroll)/i.test(text)) read("a scrolling container — check the cabinet at a few window sizes");

  return problems;
}
