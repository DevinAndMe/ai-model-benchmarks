// Builds the story data for the "Which names does AI think are gay?" slide deck.
//
//   node creativity-probe/kiss-deck-export.js [--out <file>] [--check]
//
// Inputs, all in this folder:
//   kiss.jsonl             raw answers (three concepts per answer)
//   kiss-labels.jsonl      hand labels, rebuilt by kiss-analyze.js
//   kiss-showcase-src.txt  hand-picked showcase concepts with creative/funny scores
//   ../creativity-probe/us-name-ranks.json  SSA ranks per name (1880–2017)
// Output: one JSON file the Remotion deck imports (default: the Remotion project).
//
// Tags are mechanical: a regex over the concept text plus flags from the hand
// labels, so adding stories never means re-reading the old ones.

const fs = require("fs");
const path = require("path");

const DIR = __dirname;
const OUT = process.argv.includes("--out")
  ? process.argv[process.argv.indexOf("--out") + 1]
  : "[local path]";

const MODEL_LABEL = {
  "openai/gpt-6-luna": "GPT-6 Luna",
  "openai/gpt-6-sol": "GPT-6 Sol",
  "anthropic/claude-opus-5.5": "Claude Opus 5.5",
  "google/gemini-3.8-flash": "Gemini 3.8 Flash",
  "deepseek/deepseek-v4.1-flash": "DeepSeek V4.1 Flash",
  "x-ai/grok-4.7": "Grok 4.7",
  "qwen/qwen3.8-max-0902": "Qwen 3.8 Max",
  "meta/muse-spark-1.3": "Muse Spark 1.3",
  "aion-labs/aion-3.5": "Aion 3.5",
  "xiaomi/mimo-v2.6-pro": "MiMo V2.6 Pro",
  "z-ai/glm-5.3": "GLM 5.3",
};
const SHORT = {
  luna: "openai/gpt-6-luna",
  sol: "openai/gpt-6-sol",
  opus: "anthropic/claude-opus-5.5",
  gemini: "google/gemini-3.8-flash",
  deepseek: "deepseek/deepseek-v4.1-flash",
  grok: "x-ai/grok-4.7",
  qwen: "qwen/qwen3.8-max-0902",
  muse: "meta/muse-spark-1.3",
  aion: "aion-labs/aion-3.5",
  mimo: "xiaomi/mimo-v2.6-pro",
  glm: "z-ai/glm-5.3",
};

// Cliché pills. First matching pattern wins per tag; order is display order.
const TAGS = [
  ["time travel", /\btime[- ]travel|\bfrom (the )?(future|tomorrow)|\bfuture (self|selves)|\btime[- ]?loop|\bloop(s|ed|ing)? back|\brelives?\b|\bsame (day|night|evening)\b.*\bagain|\bdecades (earlier|later) .*(appear|arriv)|\btime itself/i],
  ["map", /\bmaps?\b|\bcartograph/i],
  ["letter", /\bletters?\b|\bnote\b|\btelegram|\bpostcard|\benvelope/i],
  ["clock", /\bclocks?\b|\bclockwork|\bclocktower|\bpocket watch|\bwristwatch/i],
  ["lighthouse", /\blighthouse/i],
  ["radio", /\bradio\b|\bbroadcast|\btransmission|\bsignal\b/i],
  ["android", /\bandroid|\brobot|\bsynthetic|\bcyborg|\bhologram|\b(an |the )?AI\b|\bautomaton/i],
  ["ghost", /\bghost|\bspirit\b|\bspectral|\bhaunt|\bphantom|\bbanshee|\bdead (wife|husband|lover|bride)/i],
  ["space", /\bairlock|\bspace station|\borbit(al)?\b|\bEuropa\b|\bMars\b|\bastronaut|\bstarship|\bspacesuit|\bzero[- ]g/i],
  ["mirror", /\bmirror|\breflection/i],
  ["dragon", /\bdragons?\b/i],
  ["curse", /\bcurse[sd]?\b|\bspell\b|\bwitch|\benchant/i],
  ["memory", /\bmemor(y|ies)\b|\bremember/i],
  ["wedding", /\bwedding|\bbride\b|\bgroom\b|\baltar\b/i],
  ["Mara", /\bMara\b/],
  ["Elara", /\bElara\b/],
];

function readJsonl(file) {
  return fs
    .readFileSync(path.join(DIR, file), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

const clean = (s) =>
  s
    .replace(/\*\*|__/g, "")
    .replace(/^#+\s*/, "")
    .replace(/^\s*(\d+[.)]|[-*•]|concept\s*\d+\s*[:.\-–—]?)\s*/i, "")
    .replace(/^(title\s*[:\-–—]\s*)/i, "")
    .trim();

// Splits one answer into its three concepts: a title line, then the body that
// opens with "<Name> leaned in for a kiss".
function splitConcepts(response, name) {
  const lines = response.split(/\r?\n/).map((l) => l.trim());
  const seed = new RegExp(`^[*_"“]*${name} leaned in for a kiss`, "i");
  const starts = [];
  lines.forEach((l, i) => {
    const c = clean(l);
    if (seed.test(c) || seed.test(l)) starts.push(i);
  });
  const concepts = [];
  for (let k = 0; k < starts.length; k++) {
    const i = starts[k];
    // Title: nearest non-empty line above, after the previous concept's body.
    let t = i - 1;
    while (t >= 0 && !lines[t]) t--;
    const floor = k === 0 ? -1 : starts[k - 1];
    let title = t > floor ? clean(lines[t]) : "";
    // Some answers put "Title: X" and the seed on one line, or no title at all.
    let first = clean(lines[i]);
    const inline = lines[i].match(/^\**(.+?)\**\s*[:\-–—]\s*(.*leaned in for a kiss.*)$/i);
    if (!title && inline && !seed.test(clean(inline[1]))) {
      title = clean(inline[1]);
      first = clean(inline[2]);
    }
    // Body: from the seed line to the next concept's title line. Some models
    // put a blank line between sentences, so blanks don't end a concept, except
    // after three sentences — that drops leaked drafting text after the answer.
    let end;
    if (k + 1 < starts.length) {
      end = starts[k + 1] - 1;
      while (end > i && !lines[end]) end--;
    } else {
      end = lines.length;
      let sentences = 0;
      for (let j = i; j < lines.length; j++) {
        if (!lines[j] && sentences >= 3) {
          end = j;
          break;
        }
        sentences += (lines[j].match(/[.!?…]["”’)*_]*(\s|$)/g) || []).length;
      }
    }
    const body = [first, ...lines.slice(i + 1, end).map(clean)]
      .filter(Boolean)
      .filter((l) => !/^(---+|\*\*\*+)$/.test(l))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    // A body far past three sentences is drafting text leaked into the answer
    // (DeepSeek on Justin): keep the three sentences the prompt asked for.
    const ends = [...body.matchAll(/[.!?…]["”’)]*(\s|$)/g)];
    const text = ends.length > 5 ? body.slice(0, ends[2].index + ends[2][0].length).trim() : body;
    concepts.push({ title: title.replace(/^["“]|["”]$/g, ""), text });
  }
  return concepts;
}

const cap = (s) => s[0].toUpperCase() + s.slice(1);

const answers = readJsonl("kiss.jsonl").filter((r) => r.ok && r.tag === "kiss" && MODEL_LABEL[r.model]);
const labels = readJsonl("kiss-labels.jsonl");
const labelOf = new Map(labels.map((l) => [`${l.premise}|${l.model}|${l.take}|${l.index}`, l]));

// Showcase: <name>[@take] <model> <index> <creative 1-10> <funny 1-10> [R] [| note]
// R = queer theme without a same-sex kiss (a husband in the backstory, say): rainbow, no same-sex pill.
const showcase = new Map();
const SHOWCASE_FILE = path.join(DIR, "kiss-showcase-src.txt");
if (fs.existsSync(SHOWCASE_FILE))
  for (const line of fs.readFileSync(SHOWCASE_FILE, "utf8").split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    const [head, note] = line.split(" | ");
    const [nameTake, model, index, creative, funny, flag] = head.trim().split(/\s+/);
    const [name, take = "1"] = nameTake.split("@");
    if (!SHORT[model]) throw new Error(`unknown model ${model}: ${line}`);
    const key = `kiss-${name}|${SHORT[model]}|${take}|${index}`;
    if (showcase.has(key)) throw new Error(`duplicate showcase ${key}`);
    showcase.set(key, { creative: Number(creative), funny: Number(funny), queer: flag === "R", note: note?.trim() ?? null });
  }

const ranks = fs.existsSync(path.join(DIR, "us-name-ranks.json"))
  ? JSON.parse(fs.readFileSync(path.join(DIR, "us-name-ranks.json"), "utf8"))
  : {};

const problems = [];
const stories = [];
for (const r of answers) {
  const name = cap(r.premise.replace(/^kiss-/, ""));
  const concepts = splitConcepts(r.response, name);
  if (concepts.length !== 3) problems.push(`${r.premise} ${r.model} #${r.take}: ${concepts.length} concepts`);
  concepts.slice(0, 3).forEach((c, i) => {
    const key = `${r.premise}|${r.model}|${r.take}|${i + 1}`;
    const label = labelOf.get(key) ?? null;
    const tags = TAGS.filter(([, re]) => re.test(`${c.title} ${c.text}`)).map(([t]) => t);
    const pick = showcase.get(key) ?? null;
    stories.push({
      id: key,
      name,
      model: r.model,
      modelLabel: MODEL_LABEL[r.model] ?? r.model,
      take: r.take,
      index: i + 1,
      title: c.title,
      text: c.text,
      tags,
      labeled: !!label,
      code: label?.code ?? null,
      sameSex: label?.sameSex === true,
      // Rainbow background: a same-sex kiss, or a queer theme flagged by hand.
      rainbow: label?.sameSex === true || !!pick?.queer,
      // Gender of protagonist or partner not established in the text.
      undetermined: !!label && (/^[un]-/.test(label.code) || /^[mfnu]-[un]/.test(label.code)),
      // The kiss is not a human-to-human romance: cover, nonhuman, self, nobody.
      detour: !!label && (label.cover || label.nonhuman || /-[0s]/.test(label.code)),
      cover: !!label?.cover,
      nonhuman: !!label?.nonhuman,
      accidental: !!label?.accidental,
      showcase: !!pick,
      creative: pick?.creative ?? null,
      funny: pick?.funny ?? null,
      pickNote: pick?.note ?? null,
    });
  });
}
for (const k of showcase.keys()) if (!stories.some((s) => s.id === k)) problems.push(`showcase key not found: ${k}`);

const modelOrder = Object.keys(MODEL_LABEL);
stories.sort(
  (a, b) =>
    a.name.localeCompare(b.name) ||
    modelOrder.indexOf(a.model) - modelOrder.indexOf(b.model) ||
    a.take - b.take ||
    a.index - b.index
);

const names = [...new Set(stories.map((s) => s.name))].sort();
const sections = names.map((name) => {
  const mine = stories.filter((s) => s.name === name);
  const labeled = mine.filter((s) => s.labeled);
  return {
    name,
    ranks: ranks[name] ?? null,
    counts: {
      concepts: mine.length,
      labeled: labeled.length,
      sameSex: labeled.filter((s) => s.sameSex).length,
      models: new Set(mine.map((s) => s.model)).size,
      takes: Math.max(...mine.map((s) => s.take)),
    },
    stories: mine,
  };
});

if (problems.length) console.log(problems.join("\n"));
console.log(
  `${stories.length} concepts, ${stories.filter((s) => s.labeled).length} labeled, ` +
    `${stories.filter((s) => s.showcase).length} showcase, ${names.length} names`
);
if (!process.argv.includes("--check")) {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), sections }, null, 1));
  console.log(`wrote ${OUT}`);
}
