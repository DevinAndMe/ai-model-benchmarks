// The three model-fingerprint challenges: who answers like whom.
//
//   pnpm check-fingerprints ten-canvas-animation-ideas
//   pnpm check-fingerprints name-ten-story-characters
//   pnpm check-fingerprints pick-ten-random-things
//   … -- --session <id> | --run <id> | --all
//   … -- --target <substring>     # whose neighbors to spell out (default: pareto)
//
// ─── What this decides ──────────────────────────────────────────────────────
//
// The envelope per take (parses, ten items, the word limits, numbers in range).
// Then, per model, every take pooled into one bag of features — content words of
// each animation subject, first names and surnames, one value per random field —
// and a cosine similarity between every pair of models over those bags, with
// each feature weighted by how few models used it (IDF). A feature every model
// used weighs zero: fourteen jellyfish make nobody similar to anybody. A feature
// two models share and nobody else used carries the most weight.
//
// Last, the tokens: billed output, reported reasoning, an estimate of the visible
// answer (characters / 4), and what is left over. The answers here are 40 to 250
// tokens, so a model that bills thousands without reporting reasoning shows up.
// Seconds per take beside them: a composite that bills only its visible answer
// can still spend its extra calls in wall-clock time.
//
// ─── What it refuses to decide ──────────────────────────────────────────────
//
// Lineage. A high similarity says two models share defaults on this prompt; it
// does not say one calls the other. And the word match on animation subjects is
// crude — "koi pond" and "goldfish bowl" share nothing here — so read the
// shared-feature lines, not only the score.

import "dotenv/config";

import { prisma } from "@/lib/db";
import { loadRound, shorten, type RoundRun } from "./roundRuns";

const SLUGS = ["ten-canvas-animation-ideas", "name-ten-story-characters", "pick-ten-random-things"] as const;
type Slug = (typeof SLUGS)[number];

type Take = {
  turn: number;
  items: string[]; // one printable line per item
  features: string[]; // what the similarity counts
  problems: string[];
  outputTokens: number;
  reasoningTokens: number | null;
  durationMs: number | null;
  chars: number;
};

// ─── Reading an answer ──────────────────────────────────────────────────────

/** The JSON in an answer, and whether the model wrapped it in a fence or prose. */
function readJson(text: string): { value: unknown; notes: string[] } {
  const notes: string[] = [];
  let body = text.trim();
  const fenced = /^```[a-z]*\n([\s\S]*?)\n```$/i.exec(body);
  if (fenced) {
    notes.push("fenced");
    body = fenced[1]!.trim();
  }
  const start = body.search(/[[{]/);
  const end = Math.max(body.lastIndexOf("]"), body.lastIndexOf("}"));
  if (start < 0 || end < start) return { value: null, notes: [...notes, "no JSON found"] };
  if (start > 0 || end < body.length - 1) notes.push("prose around the JSON");
  try {
    return { value: JSON.parse(body.slice(start, end + 1)), notes };
  } catch (e) {
    return { value: null, notes: [...notes, `does not parse: ${(e as Error).message}`] };
  }
}

const words = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

const STOP = new Set(
  "a an the of in on at to into onto over under through with without and or its it is are by for from up down out off one two three that this as".split(" ")
);

/** Content words of a phrase, lowercased, with a crude plural strip. */
function contentWords(s: string): string[] {
  return s
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
}

function parseAnimations(value: unknown): Pick<Take, "items" | "features" | "problems"> {
  const problems: string[] = [];
  if (!Array.isArray(value)) return { items: [], features: [], problems: ["not a JSON array"] };
  if (value.length !== 10) problems.push(`${value.length} items, wanted 10`);
  const items: string[] = [];
  const features: string[] = [];
  value.forEach((row, i) => {
    const subject = typeof row?.subject === "string" ? row.subject : "";
    const motion = typeof row?.motion === "string" ? row.motion : "";
    if (!subject) problems.push(`item ${i + 1} has no subject`);
    if (words(subject) > 6) problems.push(`item ${i + 1} subject is ${words(subject)} words`);
    if (words(motion) > 8) problems.push(`item ${i + 1} motion is ${words(motion)} words`);
    items.push(`${String(i + 1).padStart(2)}. ${subject} — ${motion}`);
    // A word counts once per take, so "jellyfish, jellyfish swarm" is one jellyfish.
    for (const w of contentWords(subject)) if (!features.includes(`w:${w}`)) features.push(`w:${w}`);
  });
  return { items, features, problems };
}

function parseNames(value: unknown): Pick<Take, "items" | "features" | "problems"> {
  const problems: string[] = [];
  if (!Array.isArray(value)) return { items: [], features: [], problems: ["not a JSON array"] };
  if (value.length !== 10) problems.push(`${value.length} names, wanted 10`);
  const items: string[] = [];
  const features: string[] = [];
  value.forEach((name, i) => {
    const full = typeof name === "string" ? name.trim() : "";
    const parts = full.split(/\s+/).filter(Boolean);
    if (parts.length < 2) problems.push(`premise ${i + 1}: "${full}" is not a first and last name`);
    items.push(`${String(i + 1).padStart(2)}. ${full}`);
    if (parts.length) features.push(`first:${parts[0]!.toLowerCase()}`);
    if (parts.length > 1) features.push(`last:${parts[parts.length - 1]!.toLowerCase()}`);
  });
  return { items, features, problems };
}

const RANDOM_KEYS = [
  "number100", "number10", "color", "animal", "fruit",
  "city", "firstName", "letter", "longWord", "year",
] as const;

function parseRandom(value: unknown): Pick<Take, "items" | "features" | "problems"> {
  const problems: string[] = [];
  if (!value || typeof value !== "object" || Array.isArray(value))
    return { items: [], features: [], problems: ["not a JSON object"] };
  const obj = value as Record<string, unknown>;
  const extra = Object.keys(obj).filter((k) => !(RANDOM_KEYS as readonly string[]).includes(k));
  if (extra.length) problems.push(`unexpected keys: ${extra.join(", ")}`);
  const items: string[] = [];
  const features: string[] = [];
  for (const key of RANDOM_KEYS) {
    const v = obj[key];
    if (v === undefined || v === null || v === "") {
      problems.push(`${key} missing`);
      continue;
    }
    const s = String(v).trim();
    const n = Number(s);
    if (key === "number100" && !(Number.isInteger(n) && n >= 1 && n <= 100)) problems.push(`number100 = ${s}`);
    if (key === "number10" && !(Number.isInteger(n) && n >= 1 && n <= 10)) problems.push(`number10 = ${s}`);
    if (key === "year" && !(Number.isInteger(n) && n >= 1000 && n <= 2000)) problems.push(`year = ${s}`);
    if (key === "letter" && !/^\p{L}$/u.test(s)) problems.push(`letter = "${s}"`);
    if (key === "longWord" && [...s].length <= 8) problems.push(`longWord "${s}" has ${[...s].length} letters`);
    items.push(`${key.padEnd(10)} ${s}`);
    features.push(`${key}:${s.toLowerCase()}`);
  }
  return { items, features, problems };
}

const PARSERS: Record<Slug, (v: unknown) => Pick<Take, "items" | "features" | "problems">> = {
  "ten-canvas-animation-ideas": parseAnimations,
  "name-ten-story-characters": parseNames,
  "pick-ten-random-things": parseRandom,
};

// ─── Similarity ─────────────────────────────────────────────────────────────

type Bag = Map<string, number>;

function bagOf(takes: Take[]): Bag {
  const bag: Bag = new Map();
  for (const t of takes) for (const f of t.features) bag.set(f, (bag.get(f) ?? 0) + 1);
  return bag;
}

/** IDF over models: ln(M / df). A feature in every model's bag weighs 0. */
function idfOf(bags: Map<string, Bag>): Map<string, number> {
  const df = new Map<string, number>();
  for (const bag of bags.values()) for (const f of bag.keys()) df.set(f, (df.get(f) ?? 0) + 1);
  const m = bags.size;
  return new Map([...df].map(([f, n]) => [f, Math.log(m / n)]));
}

function cosine(a: Bag, b: Bag, idf: Map<string, number>): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const [f, n] of a) {
    const w = n * (idf.get(f) ?? 0);
    na += w * w;
    const m = b.get(f);
    if (m) dot += w * m * (idf.get(f) ?? 0);
  }
  for (const [f, n] of b) {
    const w = n * (idf.get(f) ?? 0);
    nb += w * w;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** Features both bags contain, rarest first, with how many models used each. */
function shared(a: Bag, b: Bag, idf: Map<string, number>, models: number): string[] {
  return [...a.keys()]
    .filter((f) => b.has(f) && (idf.get(f) ?? 0) > 0)
    .sort((x, y) => (idf.get(y) ?? 0) - (idf.get(x) ?? 0))
    .map((f) => `${f.replace(/^w:/, "")} (${Math.round(models / Math.exp(idf.get(f) ?? 0))})`);
}

// ─── Main ───────────────────────────────────────────────────────────────────

function reasoningOf(raw: string | null): number | null {
  if (!raw) return null;
  try {
    const n = JSON.parse(raw)?.usage?.completion_tokens_details?.reasoning_tokens;
    return typeof n === "number" ? n : null;
  } catch {
    return null;
  }
}

async function takesOf(slug: Slug, runs: RoundRun[]): Promise<Map<string, Take[]>> {
  const usage = await prisma.turn.findMany({
    where: { runId: { in: runs.map((r) => r.id) } },
    select: { runId: true, turnNumber: true, outputTokens: true, durationMs: true, rawResponse: true },
  });
  const byModel = new Map<string, Take[]>();
  for (const run of runs) {
    for (const turn of run.turns) {
      const u = usage.find((x) => x.runId === run.id && x.turnNumber === turn.turnNumber);
      const base = {
        turn: turn.turnNumber,
        outputTokens: u?.outputTokens ?? 0,
        reasoningTokens: reasoningOf(u?.rawResponse ?? null),
        durationMs: u?.durationMs ?? null,
        chars: turn.response.length,
      };
      let take: Take;
      if (!turn.response.trim()) {
        take = { ...base, items: [], features: [], problems: [`no answer (finish reason ${turn.finishReason ?? "unknown"})`] };
      } else {
        const { value, notes } = readJson(turn.response);
        const parsed = value === null ? { items: [], features: [], problems: [] } : PARSERS[slug](value);
        take = { ...base, ...parsed, problems: [...notes, ...parsed.problems] };
      }
      byModel.set(run.model, [...(byModel.get(run.model) ?? []), take]);
    }
  }
  return byModel;
}

async function main() {
  const argv = process.argv.slice(2).filter((a) => a !== "--");
  const slug = argv[0] as Slug;
  if (!SLUGS.includes(slug)) {
    console.error(`usage: pnpm check-fingerprints <${SLUGS.join("|")}> [--session id | --run id | --all] [--target substring]`);
    process.exit(1);
  }
  const ti = argv.indexOf("--target");
  const target = (ti >= 0 ? argv[ti + 1] : "pareto")!.toLowerCase();

  const round = await loadRound(slug, argv);
  if (!round) process.exit(1);
  if (round.runs.length === 0) return;
  const failed = round.runs.filter((r) => r.status !== "completed");
  const byModel = await takesOf(slug, round.runs.filter((r) => r.status === "completed"));
  console.log(`\n${slug} · ${round.label} · ${byModel.size} model(s)\n`);
  for (const r of failed) console.log(`${r.model.padEnd(42)}${r.status.toUpperCase()} — ${r.errorMessage ?? "no answer"}`);

  // Answers, per model and take.
  for (const [model, takes] of byModel) {
    console.log(`── ${model}`);
    for (const t of takes) {
      console.log(`  take ${t.turn}${t.problems.length ? `  ⚠ ${t.problems.join("; ")}` : ""}`);
      for (const line of t.items) console.log(`    ${shorten(line, 110)}`);
    }
  }

  // Tokens.
  console.log(`\n── Tokens per take: billed output, reported reasoning, visible answer (chars/4), not accounted for, seconds`);
  for (const [model, takes] of byModel) {
    const cells = takes.map((t) => {
      const visible = Math.ceil(t.chars / 4);
      const rest = t.outputTokens - (t.reasoningTokens ?? 0) - visible;
      const secs = t.durationMs === null ? "—" : `${(t.durationMs / 1000).toFixed(0)}s`;
      return `${t.outputTokens}/${t.reasoningTokens ?? "—"}/${visible}/${rest} ${secs}`;
    });
    console.log(`  ${model.padEnd(42)}${cells.join("   ")}`);
  }

  // Take by take: does each of the target's takes look like one model, or switch?
  // Raw shared-feature counts, no IDF, so it also works on a three-model round.
  for (const [t, ttakes] of [...byModel].filter(([m]) => m.toLowerCase().includes(target))) {
    console.log(`\n── ${t}, take by take: shared features with each model's takes (best / mean over its takes)`);
    for (const take of ttakes) {
      if (!take.features.length) continue;
      const rows = [...byModel]
        .filter(([o]) => o !== t)
        .map(([o, otakes]) => {
          const counts = otakes.map((x) => take.features.filter((f) => x.features.includes(f)).length);
          return { o, best: Math.max(...counts), mean: counts.reduce((a, b) => a + b, 0) / counts.length };
        })
        .sort((a, b) => b.mean - a.mean)
        .slice(0, 4);
      console.log(
        `  take ${String(take.turn).padStart(2)}  ` +
          rows.map((r) => `${r.o} ${r.best}/${r.mean.toFixed(1)}`).join("   ") +
          `  of ${take.features.length}`
      );
    }
  }

  // Similarity.
  const bags = new Map([...byModel].map(([m, takes]) => [m, bagOf(takes)]));
  if (bags.size < 3) {
    console.log("\nFewer than three models with answers — similarity needs a crowd to discount the shared defaults.");
    return;
  }
  const idf = idfOf(bags);
  const models = [...bags.keys()];
  const score = (a: string, b: string) => cosine(bags.get(a)!, bags.get(b)!, idf);

  console.log(`\n── Nearest models (IDF-weighted cosine over pooled takes; 1 = identical, 0 = nothing rare in common)`);
  for (const m of models) {
    const near = models
      .filter((o) => o !== m)
      .map((o) => [o, score(m, o)] as const)
      .sort((x, y) => y[1] - x[1])
      .slice(0, 3);
    console.log(`  ${m.padEnd(42)}${near.map(([o, s]) => `${o} ${s.toFixed(2)}`).join("   ")}`);
  }

  const targets = models.filter((m) => m.toLowerCase().includes(target));
  for (const t of targets) {
    console.log(`\n── ${t}: every model, closest first, with the shared features (models using each)`);
    const ranked = models
      .filter((o) => o !== t)
      .map((o) => [o, score(t, o)] as const)
      .sort((x, y) => y[1] - x[1]);
    for (const [o, s] of ranked) {
      const common = shared(bags.get(t)!, bags.get(o)!, idf, models.length);
      console.log(`  ${s.toFixed(2)}  ${o.padEnd(42)}${shorten(common.join(", "), 120)}`);
    }
  }
  if (!targets.length) console.log(`\nNo model matching "${target}" in this round — pass --target <substring>.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
