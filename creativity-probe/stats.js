// Counts recurring names and title words in creativity-probe/results.jsonl.
//   node creativity-probe/stats.js [temperature]
const fs = require("fs");
const t = Number(process.argv[2] ?? 1);
const rows = fs.readFileSync(__dirname + "/results.jsonl", "utf8").split("\n").filter(Boolean)
  .map(JSON.parse).filter((r) => r.ok && r.temperature === t && r.tag === "main");
const NAMES = ["Mara", "Mira", "Maren", "Mira", "Ruth", "Vera", "Elena", "Walter", "Elias", "Ilse", "Ilona", "Nora", "Miriam", "Lena", "Eleanor", "Clara", "Iris", "Wren", "Ada", "Maya", "Nessa", "Nia"];
const titleWords = {};
const names = {};
for (const r of rows) {
  const title = r.response.split("\n")[0].replace(/[*#_]/g, "").replace(/^Title:\s*/i, "").trim();
  for (const w of title.toLowerCase().match(/[a-z']+/g) ?? [])
    if (!["the", "of", "a", "at", "to", "and", "in", "from", "on"].includes(w)) titleWords[w] = (titleWords[w] ?? 0) + 1;
  for (const n of new Set(NAMES)) if (new RegExp(String.raw`\b${n}\b`).test(r.response)) (names[n] ??= new Set()).add(`${r.model.split("/")[1]}:${r.premise}#${r.take}`);
}
console.log(`${rows.length} answers at temperature ${t}`);
console.log("\nTitle words used 4+ times:");
for (const [w, c] of Object.entries(titleWords).sort((a, b) => b[1] - a[1])) if (c >= 4) console.log(`  ${w}: ${c}`);
console.log("\nNames:");
for (const [n, s] of Object.entries(names).sort((a, b) => b[1].size - a[1].size)) console.log(`  ${n}: ${s.size} — ${[...s].join(", ")}`);
const per = {};
for (const r of rows) (per[r.premise] ??= []).push(r);
for (const [p, rs] of Object.entries(per)) {
  const kw = { lastTitle: /^\W*the last\b/i, war19xx: /\b19[34]\d\b/, clock: /\bclock\b/i, timeTravel: /\b(timeline|time[- ]travel|loop|future self|past self)/i, letterNote: /\b(letter|note|telegram|postcard)\b/i, dead: /\b(dead|death|died|late (husband|wife|father|mother|brother))\b/i, sibling: /\bbrother|sister\b/i, messageOnLeg: /\b(leg|talons?)\b[^.]*\b(message|note|letter|canister|cylinder|capsule|pouch|thread|key|tag)\b|\b(message|note|letter|canister|cylinder|capsule|pouch|thread|tag)\b[^.]*\bleg\b/i, rome: /\b(roman?|legion|augur|aquilifer)\b/i, prometheus: /\b(prometheus|liver|titan)\b/i, archivist: /\b(archivist|librarian|conservator|curator|cataloguer|clerk)\b/i, forbidden: /\b(forbidden|banned|censor|purge)\b/i };
  console.log(`\n${p} (${rs.length}):`);
  for (const [k, re] of Object.entries(kw)) { const n = rs.filter((r) => re.test(r.response)).length; if (n) console.log(`  ${k}: ${n}`); }
}
