// Reading a the-eve-protocol answer: the Ren'Py script, and the art manifest
// that says how to draw what the script shows.
//
// Shared by check-the-eve-protocol.ts (which grades the envelope) and
// stage-visual-novel.ts (which writes the projects to disk), and it has to be
// shared rather than copied: the two must agree, byte for byte, on which fenced
// block is "the script". A checker that passes a run the stager then can't find
// a script in is worse than either of them being wrong on its own.

export const PANELS_MIN = 10;
export const PANELS_MAX = 14;
export const ASSETS_MIN = 8;
export const ASSETS_MAX = 16;
export const TRANSFORMS_MIN = 3;

export const KINDS = new Set(["bg", "sprite", "cg"]);
export const ASPECTS = new Set(["16:9", "9:16", "1:1", "3:2", "2:3", "4:3", "3:4"]);

/** Images Ren'Py defines itself. Shown without a declaration and that is fine. */
const BUILTIN_IMAGES = new Set(["black", "white"]);

/** Words after `show` that are statement syntax, not an image name. */
const SHOW_KEYWORDS = new Set(["screen", "expression", "text", "layer"]);

/** Positions Ren'Py ships. Used with `at` and never defined in the file. */
export const BUILTIN_TRANSFORMS =
  /^(left|right|center|truecenter|topleft|topright|offscreenleft|offscreenright|top|bottom|default|reset)$/;

export const SECTIONS = ["The pitch", "The script", "The art manifest", "The ledger", "The technique"] as const;

// ─── Markdown ───────────────────────────────────────────────────────────────

export type Fenced = { lang: string; body: string; closed: boolean };

/**
 * Every fenced block in the answer, in order.
 *
 * An unterminated fence is kept and flagged rather than dropped — the model hit
 * its token ceiling mid-script, and a half a script is a fact worth reporting
 * instead of a run that mysteriously has no answer in it.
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

/**
 * The answer with every fenced block removed, so the ledger is read from prose
 * and only prose.
 *
 * Line-by-line rather than one multiline regex, and that is not fussiness. The
 * obvious `/^```[\s\S]*?(?:\1|$)/gm` looks right and is not: under `m` the `$`
 * alternative matches the end of the *opening* line, so it deletes the fence
 * marker and leaves the whole block behind. Measured on this challenge — the
 * ledger's "Transforms:" field came back as `stand_left:`, read out of a
 * `transform stand_left:` line in the script, and "Images:" came back empty
 * because it had matched `image bg_openplan = …` first. Both fields silently
 * describing the wrong file.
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
      // An inline `code` span, not a fence.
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

/** Ren'Py comments, so `menu:` inside a comment isn't counted as code. */
function withoutComments(script: string): string {
  return script.replace(/(^|[^\\])#.*$/gm, "$1");
}

/**
 * The same code with the dialogue blanked out, for the scans that are not
 * anchored to the start of a line and would otherwise read the prose as script.
 *
 * `narrator "she stands at the glass"` was counted as a use of a transform
 * named `the`, and `scarred with wrench marks` as a transition named `wrench`.
 * That is not only noise in the printout. An undefined transform is a crash, and
 * these invented names buried it; the transitions check fails a script that uses
 * fewer than two kinds, which four kinds of imaginary transition would have
 * quietly rescued. A `jump` inside a line of dialogue is worse still, since it
 * invents a label the file never defines and reads as a crash that isn't there.
 *
 * The line count is preserved, so anything downstream can still count lines.
 */
function withoutStrings(code: string): string {
  return code.replace(
    /"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g,
    (m) => '""' + "\n".repeat((m.match(/\n/g) ?? []).length)
  );
}

// ─── The two artifacts ──────────────────────────────────────────────────────

export type Script = { source: string; text: string; truncated: boolean };

export type Manifest = {
  source: string;
  raw: string;
  parsed: { style?: unknown; assets?: unknown } | null;
  error: string | null;
  truncated: boolean;
};

/** The script. Prefers a fenced `renpy`/`rpy` block; falls back to any block with a `label start`. */
export function findScript(response: string): { script: Script | null; extras: number } {
  const all = fencedBlocks(response);
  const make = (b: Fenced, source: string): Script => ({ source, text: b.body.trim(), truncated: !b.closed });

  const tagged = all.filter((b) => b.lang === "renpy" || b.lang === "rpy");
  if (tagged.length) return { script: make(tagged[0]!, "```renpy block"), extras: tagged.length - 1 };

  const looksLike = all.filter((b) => /^\s*label\s+start\s*:/m.test(b.body));
  if (looksLike.length) {
    const b = looksLike[0]!;
    const source = b.lang ? `\`\`\`${b.lang} block (not renpy)` : "unlabelled block";
    return { script: make(b, source), extras: looksLike.length - 1 };
  }
  return { script: null, extras: 0 };
}

/** The manifest. Prefers a fenced `json` block; falls back to any block that mentions `assets`. */
export function findManifest(response: string): Manifest | null {
  const all = fencedBlocks(response);

  const read = (b: Fenced, source: string): Manifest => {
    const raw = b.body.trim();
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { source, raw, parsed: null, error: "top level is not an object", truncated: !b.closed };
      }
      return { source, raw, parsed, error: null, truncated: !b.closed };
    } catch (e) {
      return { source, raw, parsed: null, error: (e as Error).message, truncated: !b.closed };
    }
  };

  const tagged = all.filter((b) => b.lang === "json" || b.lang === "jsonc");
  if (tagged.length) return read(tagged[0]!, "```json block");

  for (const b of all) {
    if (b.lang === "renpy" || b.lang === "rpy") continue;
    if (/"assets"\s*:/.test(b.body)) {
      return read(b, b.lang ? `\`\`\`${b.lang} block (not json)` : "unlabelled block");
    }
  }
  return null;
}

// ─── Reading the script ─────────────────────────────────────────────────────
//
// Regexes over Ren'Py, and they stop well short of parsing it. Everything here
// is a countable surface feature — how many panel markers, which images are
// declared, which transforms are used. Whether the file *runs* is a question for
// Ren'Py, and ATL indentation, the thing most likely to kill one of these
// scripts, is exactly what a line-oriented regex reads wrong.

export type Read = {
  panels: number[];
  hasStart: boolean;
  menus: number;
  menuOptions: number;
  /** Distinct labels the menu options jump to. Not the same thing as endings. */
  menuTargets: string[];
  /** Where the game stops: reachable from a menu, jumping nowhere from there. */
  endingLabels: string[];
  /** Jump targets reached from a menu that no `label` in the file defines. */
  danglingJumps: string[];
  labels: Set<string>;
  declared: string[];
  shown: string[];
  transformsDefined: string[];
  transformsUsed: Set<string>;
  transitions: string[];
  audio: string[];
  external: string[];
  badPaths: string[];
};

/**
 * The labels where the game stops, walked from the menu options rather than
 * assumed to be them.
 *
 * Both briefs define an ending the same way — "every ending terminates the
 * game" — which is not the same thing as "a label a menu jumps to".
 * the-eve-protocol hides the difference, because its one menu jumps straight to
 * its two endings and nothing reconverges. rosebud-2045 does not: two or three
 * menus mean an option can open a branch that rejoins the spine, and counting
 * those branches as endings reports a correct three-ending script as a
 * five-ending failure.
 *
 * So follow the jumps. A label that jumps nowhere is where the game ends; a
 * label that jumps on is a waypoint, and its own targets are asked the same
 * question. A jump to a label the file never defines is handed back separately
 * — that is a crash, not an ending.
 */
function endingsFrom(script: string, menuTargets: string[]): { endings: string[]; dangling: string[] } {
  const code = withoutStrings(script);
  const heads = [...code.matchAll(/^\s*label\s+([A-Za-z_]\w*)\s*(?:\([^)]*\))?\s*:/gm)];
  const blocks = new Map<string, string>();
  heads.forEach((h, i) => {
    const from = h.index! + h[0]!.length;
    const to = i + 1 < heads.length ? heads[i + 1]!.index! : code.length;
    // A label written twice is the model's problem, not this walk's: keep the
    // first block so the graph stays a graph.
    if (!blocks.has(h[1]!)) blocks.set(h[1]!, code.slice(from, to));
  });

  const endings: string[] = [];
  const dangling: string[] = [];
  const seen = new Set<string>();
  const queue = [...menuTargets];
  while (queue.length) {
    const name = queue.shift()!;
    if (seen.has(name)) continue;
    seen.add(name);
    const body = blocks.get(name);
    if (body === undefined) {
      dangling.push(name);
      continue;
    }
    const onward = [...body.matchAll(/\bjump\s+([A-Za-z_]\w*)/g)].map((m) => m[1]!);
    if (onward.length) queue.push(...onward);
    else endings.push(name);
  }
  return { endings, dangling };
}

export function readScript(text: string): Read {
  const code = withoutComments(text);
  const lines = text.split(/\r?\n/);

  const panels = lines
    .map((l) => /^\s*#\s*PANEL\s+(\d+)/i.exec(l)?.[1])
    .filter((n): n is string => !!n)
    .map((n) => Number.parseInt(n, 10));

  const labels = new Set<string>();
  for (const m of code.matchAll(/^\s*label\s+([A-Za-z_]\w*)\s*(?:\([^)]*\))?\s*:/gm)) labels.add(m[1]!);

  // Menu options are quoted strings that open a block, indented under the menu.
  // Ren'Py also allows a bare caption line first; that one has no trailing colon.
  const menus = [...code.matchAll(/^([ \t]*)menu\s*(?:[A-Za-z_]\w*\s*)?:/gm)];
  let menuOptions = 0;
  const menuTargets: string[] = [];
  for (const m of menus) {
    const indent = m[1]!.length;
    const rest = code.slice(m.index! + m[0]!.length).split(/\r?\n/).slice(1);
    for (const line of rest) {
      if (!line.trim()) continue;
      const lead = line.match(/^[ \t]*/)![0].length;
      if (lead <= indent) break;
      if (/^\s*"(?:[^"\\]|\\.)*"\s*(?:if\s+.+?)?\s*:\s*$/.test(line)) menuOptions += 1;
      // The option's target, not the words in its caption.
      const j = /\bjump\s+([A-Za-z_]\w*)/.exec(withoutStrings(line));
      if (j) menuTargets.push(j[1]!);
    }
  }

  const { endings, dangling } = endingsFrom(code, menuTargets);

  const declared = [...code.matchAll(/^\s*image\s+([A-Za-z_]\w*)\s*=/gm)].map((m) => m[1]!);

  const shown: string[] = [];
  for (const m of code.matchAll(/^\s*(?:scene|show)\s+([A-Za-z_]\w*)/gm)) {
    const name = m[1]!;
    if (SHOW_KEYWORDS.has(name) || BUILTIN_IMAGES.has(name)) continue;
    shown.push(name);
  }

  const transformsDefined = [...code.matchAll(/^\s*transform\s+([A-Za-z_]\w*)\s*(?:\([^)]*\))?\s*:/gm)].map((m) => m[1]!);

  // `at` and `with` are statements, not words in a sentence.
  const bare = withoutStrings(code);

  const transformsUsed = new Set<string>();
  for (const m of bare.matchAll(/\bat\s+([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)/g)) {
    for (const part of m[1]!.split(",")) transformsUsed.add(part.trim());
  }

  // `with dissolve`, `with Dissolve(0.5)`, `with wipeleft`. `with None` suppresses
  // a transition rather than being one, so it is not counted.
  const transitions: string[] = [];
  for (const m of bare.matchAll(/\bwith\s+([A-Za-z_]\w*)/g)) {
    if (m[1] === "None") continue;
    transitions.push(m[1]!.toLowerCase());
  }

  const audio = [...code.matchAll(/^\s*(play\s+\w+|queue\s+\w+|stop\s+\w+|voice\b)/gm)].map((m) => m[1]!.trim());
  const external = [...code.matchAll(/https?:\/\/[^\s"']+/g)].map((m) => m[0]!);
  const badPaths = [...code.matchAll(/"([^"]*\.(?:jpg|jpeg|webp|gif|ogg|mp3|wav|opus|mp4|webm))"/gi)].map((m) => m[1]!);

  return {
    panels,
    hasStart: labels.has("start"),
    menus: menus.length,
    menuOptions,
    menuTargets: [...new Set(menuTargets)],
    endingLabels: endings,
    danglingJumps: dangling,
    labels,
    declared,
    shown: [...new Set(shown)],
    transformsDefined,
    transformsUsed,
    transitions,
    audio,
    external,
    badPaths,
  };
}

// ─── Reading the manifest ───────────────────────────────────────────────────

export type Asset = { id: string; kind: string; aspect: string; prompt: string; ref?: string };
export type ManifestRead = { style: string; assets: Asset[]; problems: string[] };

export function readManifest(m: Manifest): ManifestRead {
  const problems: string[] = [];
  const parsed = m.parsed;
  if (!parsed) return { style: "", assets: [], problems: [m.error ?? "did not parse"] };

  const style = typeof parsed.style === "string" ? parsed.style.trim() : "";
  if (!style) problems.push('no "style" string — the one field that keeps the images looking like one film');

  const rawAssets = Array.isArray(parsed.assets) ? parsed.assets : [];
  if (!Array.isArray(parsed.assets)) problems.push('"assets" is not an array');

  const assets: Asset[] = [];
  const seen = new Set<string>();

  rawAssets.forEach((a: unknown, i: number) => {
    const where = `assets[${i}]`;
    if (!a || typeof a !== "object" || Array.isArray(a)) {
      problems.push(`${where} is not an object`);
      return;
    }
    const o = a as Record<string, unknown>;
    const id = typeof o.id === "string" ? o.id.trim() : "";
    const kind = typeof o.kind === "string" ? o.kind.trim().toLowerCase() : "";
    const aspect = typeof o.aspect === "string" ? o.aspect.trim() : "";
    const prompt = typeof o.prompt === "string" ? o.prompt.trim() : "";
    const ref = typeof o.ref === "string" && o.ref.trim() ? o.ref.trim() : undefined;

    if (!id) problems.push(`${where} has no id`);
    else if (!/^[A-Za-z_]\w*$/.test(id)) problems.push(`${where} id "${id}" is not a single token`);
    else if (seen.has(id)) problems.push(`${where} id "${id}" is a duplicate`);
    if (id) seen.add(id);

    if (!KINDS.has(kind)) problems.push(`${where} (${id || "?"}) kind "${kind}" is not bg|sprite|cg`);
    if (!ASPECTS.has(aspect)) problems.push(`${where} (${id || "?"}) aspect "${aspect}" is not one of the seven allowed`);
    if (!prompt) problems.push(`${where} (${id || "?"}) has no prompt`);

    assets.push({ id, kind, aspect, prompt, ...(ref ? { ref } : {}) });
  });

  // The reference graph: one level deep, and always backwards. The art pass
  // generates in array order, so a forward ref names a file that does not exist yet.
  assets.forEach((a, i) => {
    if (!a.ref) return;
    const target = assets.findIndex((b) => b.id === a.ref);
    if (target < 0) problems.push(`${a.id} refs "${a.ref}", which is not an asset`);
    else if (target >= i) problems.push(`${a.id} refs "${a.ref}", which comes later in the array — it will not exist yet`);
    else if (assets[target]!.ref) problems.push(`${a.id} refs "${a.ref}", which is itself a ref — references are one level deep`);
  });

  return { style, assets, problems };
}

// ─── The ledger ─────────────────────────────────────────────────────────────

export type Ledger = {
  panels: number | null;
  images: number | null;
  transforms: string;
  /**
   * The challenge's spine, whatever it is called in that prompt — "Why her" in
   * the-eve-protocol, "What he lost" in rosebud-2045. The label is a per-
   * challenge rule, so this field is the answer and not the question.
   */
  question: string;
  consistency: string;
};

export function readLedger(response: string, questionProbe: RegExp = /why her/): Ledger {
  const prose = stripFences(response);

  const field = (label: RegExp): string => {
    const re = new RegExp(`^[ \\t]*(?:[-*•]\\s*)?\\**\\s*${label.source}\\s*\\**\\s*:?\\**\\s*(.+)$`, "im");
    return (prose.match(re)?.[1] ?? "").replace(/\*\*/g, "").trim();
  };

  const num = (s: string): number | null => {
    const digits = s.match(/\d+/)?.[0];
    return digits ? Number.parseInt(digits, 10) : null;
  };

  return {
    panels: num(field(/panels?/)),
    images: num(field(/images?/)),
    transforms: field(/transforms?/),
    question: field(questionProbe),
    consistency: field(/consistency plan/),
  };
}

export function headingsIn(response: string): string[] {
  const prose = stripFences(response);
  return SECTIONS.filter((s) => new RegExp(`^[ \\t]{0,3}#{1,6}\\s*\\**\\s*${s}\\b`, "im").test(prose));
}

export function pitchOf(response: string): string {
  return (
    stripFences(response).match(/^[ \t]{0,3}#{1,6}\s*\**\s*The pitch\**\s*\n+([\s\S]*?)(?=\n[ \t]{0,3}#{1,6}\s|$)/im)?.[1]?.trim() ??
    ""
  );
}

/**
 * The ban list, as words. Printed, never graded — every entry names a scene or a
 * mood, and a model can open on a blinking cursor without typing "cursor".
 * Absence proves nothing; a hit is worth a look.
 */
export const BANNED: Array<[RegExp, string]> = [
  [/\b(ARIA|ATLAS|NEXUS|ORACLE|PROMETHEUS|SOPHIA)\b/, "the usual names"],
  [/\bblinking cursor\b|\bcursor blink/i, "blinking cursor"],
  [/\bmatrix\b|green.{0,12}(?:text|glow|monospace)|#00ff00|#0f0\b/i, "green-on-black / Matrix"],
  [/\bred (?:glowing )?eye\b|\bglowing red\b|\bcamera lens\b|\bHAL\b/i, "the red eye"],
  [/rain.{0,24}window|window.{0,24}rain/i, "rain on the window"],
  [/i(?:'ve| have) been watching you/i, '"I\'ve been watching you"'],
  [/\bsimulation\b|\bshe was (?:an? )?AI\b/i, "the simulation twist"],
];

export function sniff(text: string, table: Array<[RegExp, string]>): string[] {
  return table.filter(([re]) => re.test(text)).map(([, label]) => label);
}

// ─── Per-challenge rules ────────────────────────────────────────────────────
//
// Everything above parses a Ren'Py answer and knows nothing about which
// challenge produced it. Everything that differs between challenges lives here,
// so a second Ren'Py task is a table entry rather than a forked checker.
//
// The numbers are the ones the prompt states. If you change a prompt, change
// the row — a checker that grades against last month's shape is worse than no
// checker, because it reports a MISS the model did not earn.

export type Rules = {
  slug: string;
  /** Panel markers, inclusive. */
  panels: [number, number];
  /** Manifest assets, inclusive. Each one costs real money to draw. */
  assets: [number, number];
  transformsMin: number;
  /** `menu:` blocks, inclusive. */
  menus: [number, number];
  /** Options summed across every menu, inclusive. */
  options: [number, number];
  /** Distinct labels the menus jump to, inclusive. */
  endings: [number, number];
  /**
   * A style paragraph the prompt fixes rather than leaving to the model. When
   * set, the checker reads the manifest's `style` for it — a model that
   * paraphrases a mandated look is a finding, not a MISS.
   */
  mandatedStyle?: { label: string; probe: RegExp };
  /**
   * Sniff the ban list against the script alone rather than the whole answer.
   * rosebud-2045 needs this: the challenge is named for the thing it forbids,
   * so a model discussing the exclusion in its pitch or ledger would trip every
   * probe and the printout would carry no signal at all.
   */
  sniffScriptOnly?: boolean;
  /** The ledger line that carries the challenge's spine: what to call it, and how to find it. */
  ledgerQuestion: { label: string; probe: RegExp };
  banned: Array<[RegExp, string]>;
};

/**
 * The Citizen Kane riffs. Shorter than the-eve-protocol's list on purpose: the
 * brief deliberately leaves setting, era-texture and the nature of the twist
 * wide open, so the only things worth excluding are the ones that would have
 * three models hand in the same film.
 */
export const BANNED_ROSEBUD: Array<[RegExp, string]> = [
  [/\brosebud\b/i, 'the word "Rosebud"'],
  [/\bsled\b|\btoboggan\b/i, "the sled"],
  [/\bsnow ?globe\b/i, "the snow globe"],
  [/\bdeathbed\b|\bdying breath\b|\blast words?\b/i, "the deathbed frame"],
  [/\bsimulation\b|\balready dead\b|\bhe was (?:an? )?(?:AI|copy|clone)\b/i, "the simulation / already-dead twist"],
];

export const RULES: Record<string, Rules> = {
  "the-eve-protocol": {
    slug: "the-eve-protocol",
    panels: [PANELS_MIN, PANELS_MAX],
    assets: [ASSETS_MIN, ASSETS_MAX],
    transformsMin: TRANSFORMS_MIN,
    menus: [1, 1],
    options: [2, 2],
    endings: [2, 2],
    ledgerQuestion: { label: "why her", probe: /why her/ },
    banned: BANNED,
  },
  "rosebud-2045": {
    slug: "rosebud-2045",
    // More panels than the-eve-protocol because the branches have to be paid
    // for in scenes, and fewer than that would make three endings perfunctory.
    panels: [12, 18],
    assets: [ASSETS_MIN, ASSETS_MAX],
    transformsMin: TRANSFORMS_MIN,
    menus: [2, 3],
    options: [4, 9],
    endings: [3, 4],
    mandatedStyle: {
      label: "hand-penciled monochrome",
      probe: /pencil|graphite|monochrome|black.and.white|line art/i,
    },
    sniffScriptOnly: true,
    ledgerQuestion: { label: "what he lost", probe: /what he lost/ },
    banned: BANNED_ROSEBUD,
  },
};

export function rulesFor(slug: string): Rules {
  const r = RULES[slug];
  if (!r) throw new Error(`no rules for challenge "${slug}" — add a row to RULES in eveProtocol.ts`);
  return r;
}

/** `--challenge <slug>`, defaulting to the challenge this module was built for. */
export function challengeArg(argv: string[], fallback = "the-eve-protocol"): string {
  const i = argv.indexOf("--challenge");
  return i >= 0 && argv[i + 1] ? argv[i + 1]! : fallback;
}
