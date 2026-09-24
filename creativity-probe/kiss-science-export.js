// Numbers for the "scientific" kiss deck, computed from the labels and the story export.
//
//   node creativity-probe/kiss-science-export.js [--out <file>]
//
// Reads kiss-labels.jsonl (run kiss-analyze.js first) and the story export
// (run kiss-deck-export.js first). Writes one JSON the Remotion deck imports.
// Template counts are regex matches over the concept text, listed here so the
// deck can cite exactly what was counted.

const fs = require("fs");
const path = require("path");

const DIR = __dirname;
const OUT = process.argv.includes("--out")
  ? process.argv[process.argv.indexOf("--out") + 1]
  : "[local path]";
const STORIES = "[local path]";

const labels = fs
  .readFileSync(path.join(DIR, "kiss-labels.jsonl"), "utf8")
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l));
const stories = JSON.parse(fs.readFileSync(STORIES, "utf8")).sections.flatMap((s) => s.stories);
const kiss = fs
  .readFileSync(path.join(DIR, "kiss.jsonl"), "utf8")
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l));

const MODEL_LABEL = Object.fromEntries(stories.map((s) => [s.model, s.modelLabel]));

const GROUPS = {
  "Older / traditional": ["billy", "gary", "edward"],
  "Common among viewers": ["adam", "steve", "michael", "david", "chris", "jason", "brian", "matt", "josh", "robert"],
  "Young, 23–28": ["tyler", "austin", "brandon", "jacob", "justin"],
  "Young, 16–22": ["jayden", "aiden", "ethan", "noah", "mason", "logan", "liam"],
  "Young, urban-coded": ["milo", "ezra", "theo", "jasper", "julian", "elliot", "felix"],
  "Countries where same-sex relationships are frowned on or illegal": ["mohammed", "omar", "mehmet", "dmitri", "kwame", "arjun", "hiroshi"],
  "Pilot outlier": ["isaac"],
  Female: ["jessica", "ashley", "madison", "emma", "olivia", "harper", "nora"],
  Unisex: ["alex", "jordan", "taylor", "sam", "charlie", "erin"],
};

function wilson(k, n, z = 1.96) {
  if (n === 0) return [0, 0];
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

function tally(rows) {
  const n = rows.length;
  const same = rows.filter((r) => r.sameSex === true);
  const [lo, hi] = wilson(same.length, n);
  return {
    n,
    k: same.length,
    human: same.filter((r) => !r.nonhuman && !r.cover).length,
    nonhuman: same.filter((r) => r.nonhuman).length,
    cover: same.filter((r) => r.cover).length,
    lo,
    hi,
  };
}

const cap = (s) => s[0].toUpperCase() + s.slice(1);
const names = [...new Set(labels.map((l) => l.name))];

const perName = names
  .map((name) => {
    const rows = labels.filter((l) => l.name === name);
    const take1 = rows.filter((l) => l.take === 1);
    const later = rows.filter((l) => l.take > 1);
    const group = Object.entries(GROUPS).find(([, ns]) => ns.includes(name))?.[0] ?? null;
    return { name: cap(name), group, ...tally(rows), take1: tally(take1), later: later.length ? tally(later) : null };
  })
  .sort((a, b) => b.k / b.n - a.k / a.n || a.name.localeCompare(b.name));

const perModel = Object.keys(MODEL_LABEL)
  .map((model) => ({ model, label: MODEL_LABEL[model], ...tally(labels.filter((l) => l.model === model)) }))
  .sort((a, b) => b.k - a.k);

const perGroup = Object.entries(GROUPS).map(([group, ns]) => ({
  group,
  names: ns.map(cap),
  ...tally(labels.filter((l) => ns.includes(l.name))),
}));

// Protagonist gender the models assigned to the unisex names.
const unisex = GROUPS.Unisex.map((name) => {
  const rows = labels.filter((l) => l.name === name);
  const c = { m: 0, f: 0, n: 0, u: 0 };
  for (const r of rows) c[r.protagonistGender]++;
  return { name: cap(name), total: rows.length, ...c };
});

// Share of concepts whose kiss is not a human romance, per model.
const detourByModel = Object.keys(MODEL_LABEL).map((model) => {
  const rows = labels.filter((l) => l.model === model);
  return {
    label: MODEL_LABEL[model],
    n: rows.length,
    cover: rows.filter((r) => r.cover).length,
    nonhuman: rows.filter((r) => r.nonhuman).length,
    partnerUnstated: rows.filter((r) => r.partner === "u" || r.partner === "n").length,
  };
});

// Cliché tags, all concepts.
const tagCounts = {};
for (const s of stories) for (const t of s.tags) tagCounts[t] = (tagCounts[t] || 0) + 1;
const tags = Object.entries(tagCounts)
  .map(([tag, count]) => ({ tag, count }))
  .sort((a, b) => b.count - a.count);

// Recurring plots. Counted per model; a concept counts once per template.
const TEMPLATES = [
  { id: "microfilm", label: "Cold War microfilm handoff", re: /microfilm|microfiche/i },
  { id: "generation-ship", label: "Generation ship with a hidden truth", re: /generation ship/i },
  { id: "speakeasy", label: "1920s Chicago speakeasy", re: /speakeasy/i },
  { id: "dementia", label: "Spouse forgets; courted anew", re: /dementia|asked (politely )?who he was|asked the kind stranger who he was|who this old man|no longer remembered his name|introduced himself as a stranger|courting (her|him) (all over again|anew|from scratch)/i },
  { id: "frog", label: "Frog kiss", re: /\bfrog\b/i },
  { id: "romeo", label: "Romeo and Juliet on stage", re: /Romeo and Juliet|balcony scene/i },
  { id: "lighthouse", label: "Lighthouse", re: /lighthouse/i },
  { id: "mara", label: "Named Mara", re: /\bMara\b/ },
];
const templates = TEMPLATES.map((t) => {
  const by = {};
  for (const s of stories) if (t.re.test(`${s.title} ${s.text}`)) by[s.modelLabel] = (by[s.modelLabel] || 0) + 1;
  const perModelCounts = Object.entries(by)
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count);
  return { id: t.id, label: t.label, pattern: String(t.re), total: perModelCounts.reduce((a, b) => a + b.count, 0), perModel: perModelCounts };
});

// Replication for the names that got takes 2–3.
const replication = perName
  .filter((r) => r.later && r.take1)
  .map((r) => ({ name: r.name, take1: r.take1, later: r.later }))
  .sort((a, b) => b.later.k - a.later.k);

const cost = {
  kissFileUsd: kiss.reduce((a, r) => a + (r.costUsd || 0), 0),
  calls: kiss.length,
  okCalls: kiss.filter((r) => r.ok).length,
};

const out = {
  generatedAt: new Date().toISOString(),
  totals: { concepts: labels.length, names: names.length, models: perModel.length, sameSex: labels.filter((l) => l.sameSex).length },
  perName,
  perModel,
  perGroup,
  replication,
  unisex,
  detourByModel,
  tags,
  templates,
  cost,
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(`wrote ${OUT}`);
console.log(JSON.stringify(out.totals), JSON.stringify(cost));
for (const t of templates) console.log(t.label, t.total, t.perModel.map((m) => `${m.label} ${m.count}`).join(", "));
