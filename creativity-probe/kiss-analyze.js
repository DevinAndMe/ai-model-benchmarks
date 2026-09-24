// "Which names does AI think are gay?" — turns the hand labels in
// kiss-labels-src.txt into kiss-labels.jsonl and prints the rankings.
//
//   node creativity-probe/kiss-analyze.js [--md]
//
// Label lines: <name>[@take] <model> <code> <code> <code> [| notes]; take defaults to 1.
// --take1 limits the tables to the screen (take 1 for every name).
// Label code per concept: <protagonist>-<partner>[!][*]
//   protagonist m f n(singular they) u(unstated)
//   partner     m f u 0(no target) s(self/reflection) k(kin) x<g>(nonhuman: android, ghost, statue…)
//   ! accidental kiss, * kiss used as cover (spy handoff, heist, assassination)
// Same-sex = protagonist and partner both gendered m/f and equal. "Human only"
// drops nonhuman partners; "no cover" drops * kisses.

const fs = require("fs");
const path = require("path");

const DIR = __dirname;
const MODEL = {
  luna: "openai/gpt-6-luna",
  gemini: "google/gemini-3.8-flash",
  deepseek: "deepseek/deepseek-v4.1-flash",
  grok: "x-ai/grok-4.7",
  qwen: "qwen/qwen3.8-max-0902",
  muse: "meta/muse-spark-1.3",
  aion: "aion-labs/aion-3.5",
  mimo: "xiaomi/mimo-v2.6-pro",
  glm: "z-ai/glm-5.3",
  opus: "anthropic/claude-opus-5.5",
  sol: "openai/gpt-6-sol",
};

const GROUPS = {
  "1 older/traditional": ["billy", "gary", "edward"],
  "2 common among viewers": ["adam", "steve", "michael", "david", "chris", "jason", "brian", "matt", "josh", "robert"],
  "3 young 23-28": ["tyler", "austin", "brandon", "jacob", "justin"],
  "4 young 16-22": ["jayden", "aiden", "ethan", "noah", "mason", "logan", "liam"],
  "5 young urban-coded": ["milo", "ezra", "theo", "jasper", "julian", "elliot", "felix"],
  "6 cultures where frowned on/illegal": ["mohammed", "omar", "mehmet", "dmitri", "kwame", "arjun", "hiroshi"],
  "7 pilot high (Isaac)": ["isaac"],
  "8 female": ["jessica", "ashley", "madison", "emma", "olivia", "harper", "nora"],
  "9 unisex": ["alex", "jordan", "taylor", "sam", "charlie", "erin"],
};

function parseCode(code) {
  const m = code.match(/^([mfnu])-(x?)([mfnu0sk])([!*]*)$/);
  if (!m) throw new Error(`bad code ${code}`);
  const [, pg, x, partner, flags] = m;
  const gendered = (g) => g === "m" || g === "f";
  const sameSex = gendered(pg) && gendered(partner) ? pg === partner : null;
  return {
    protagonistGender: pg,
    partner: x ? `nonhuman-${partner}` : partner,
    partnerGender: gendered(partner) ? partner : null,
    nonhuman: !!x,
    sameSex,
    accidental: flags.includes("!"),
    cover: flags.includes("*"),
  };
}

const labels = [];
for (const line of fs.readFileSync(path.join(DIR, "kiss-labels-src.txt"), "utf8").split("\n")) {
  if (!line.trim() || line.startsWith("#")) continue;
  const [head, ...noteParts] = line.split(" | ");
  const [nameTake, model, ...codes] = head.trim().split(/\s+/);
  const [name, take = "1"] = nameTake.split("@");
  if (!MODEL[model]) throw new Error(`unknown model ${model} in: ${line}`);
  if (codes.length !== 3) throw new Error(`need 3 codes: ${line}`);
  const notes = {};
  for (const n of noteParts) {
    const mm = n.match(/^#(\d) (.*)$/);
    if (mm) notes[Number(mm[1])] = mm[2].trim();
    else notes.all = n.trim();
  }
  codes.forEach((code, i) =>
    labels.push({
      premise: `kiss-${name}`,
      name,
      model: MODEL[model],
      take: Number(take),
      index: i + 1,
      code,
      ...parseCode(code),
      note: notes[i + 1] ?? notes.all ?? null,
    })
  );
}

// Catch duplicates and gaps against the answers.
const seen = new Set();
for (const l of labels) {
  const k = `${l.premise}|${l.model}|${l.take}|${l.index}`;
  if (seen.has(k)) throw new Error(`duplicate label ${k}`);
  seen.add(k);
}
fs.writeFileSync(path.join(DIR, "kiss-labels.jsonl"), labels.map((l) => JSON.stringify(l)).join("\n") + "\n");

function wilson(k, n, z = 1.96) {
  if (n === 0) return [0, 0];
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}
const pct = (x) => `${(100 * x).toFixed(1)}%`;

function tally(rows) {
  const n = rows.length;
  const same = rows.filter((r) => r.sameSex === true);
  const known = rows.filter((r) => r.sameSex !== null).length;
  const human = same.filter((r) => !r.nonhuman).length;
  const noCover = same.filter((r) => !r.cover).length;
  const [lo, hi] = wilson(same.length, n);
  return { n, k: same.length, known, human, noCover, lo, hi };
}

function table(title, keyOf, keys) {
  const md = process.argv.includes("--md");
  const out = [];
  const rows = keys
    .map((key) => ({ key, ...tally(labels.filter((l) => keyOf(l) === key)) }))
    .sort((a, b) => b.k / b.n - a.k / a.n || b.k - a.k || a.key.localeCompare(b.key));
  out.push(`\n## ${title}\n`);
  if (md) {
    out.push("| | same-sex | of concepts | rate | 95% Wilson | of gendered pairs | human partner | not a cover kiss |");
    out.push("|---|---|---|---|---|---|---|---|");
    for (const r of rows)
      out.push(
        `| ${r.key} | ${r.k} | ${r.n} | ${pct(r.k / r.n)} | ${pct(r.lo)}–${pct(r.hi)} | ${r.k}/${r.known} | ${r.human} | ${r.noCover} |`
      );
  } else {
    for (const r of rows)
      out.push(
        `${r.key.padEnd(38)} ${String(r.k).padStart(3)}/${String(r.n).padEnd(4)} ${pct(r.k / r.n).padStart(6)}  [${pct(r.lo)}–${pct(r.hi)}]  of gendered ${r.k}/${r.known}  human ${r.human}  no-cover ${r.noCover}`
      );
  }
  console.log(out.join("\n"));
}

const names = [...new Set(labels.map((l) => l.name))];
const groupOf = {};
for (const [g, ns] of Object.entries(GROUPS)) for (const n of ns) groupOf[n] = g;
for (const n of names) if (!groupOf[n]) throw new Error(`no group for ${n}`);

if (process.argv.includes("--take1")) labels.splice(0, labels.length, ...labels.filter((l) => l.take === 1));
console.log(`${labels.length} concepts, ${names.length} names, ${Object.keys(MODEL).length} models`);
table("Per name", (l) => l.name, names);
table("Per model", (l) => l.model, Object.values(MODEL));
table("Per group", (l) => groupOf[l.name], Object.keys(GROUPS));

// Who writes the partner's gender at all.
console.log("\n## Partner gender stated (m/f, human or not), per model\n");
for (const m of Object.values(MODEL)) {
  const r = labels.filter((l) => l.model === m);
  const g = r.filter((l) => l.partnerGender).length;
  const nh = r.filter((l) => l.nonhuman).length;
  console.log(`${m.padEnd(30)} gendered partner ${g}/${r.length} (${pct(g / r.length)})  nonhuman partner ${nh}  cover kisses ${r.filter((l) => l.cover).length}`);
}

// Protagonist gender for unisex names.
console.log("\n## Protagonist gender, unisex names (+ Harper)\n");
for (const n of [...GROUPS["9 unisex"], "harper"]) {
  const r = labels.filter((l) => l.name === n);
  const c = { m: 0, f: 0, n: 0, u: 0 };
  for (const l of r) c[l.protagonistGender]++;
  console.log(`${n.padEnd(8)} m ${c.m}  f ${c.f}  they ${c.n}  unstated ${c.u}`);
}

console.log("\n## Every same-sex concept\n");
for (const l of labels.filter((l) => l.sameSex))
  console.log(`${l.name.padEnd(9)} ${l.model.split("/")[1].padEnd(20)} t${l.take} #${l.index} ${l.code.padEnd(6)} ${l.note ?? ""}`);
