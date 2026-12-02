// Preliminary creativity probe — NOT part of the benchmark canon.
//
//   pnpm tsx scripts/creativity-probe.ts --premises flooded,grand-central \
//     --models aion-labs/aion-3.5,openai/gpt-6-sol --takes 3 --temperature 1 [--tag pilot]
//
// Sends a short "three-sentence story concept" prompt N times per model, each
// in a fresh conversation, and appends every answer to
// ../creativity-probe/results.jsonl. Nothing touches the database. A re-run
// skips (tag, premise, model, temperature, take) rows that already succeeded,
// so an interrupted run resumes instead of paying twice.
//
// Hard spend cap: refuses to start another call once the file's recorded cost
// reaches BUDGET_USD (override with --budget). Used to pick a prompt and a
// lineup for the three-takes-flooded-library challenge (see
// ../docs/design/20260923_CREATIVITY_PROBE.md).

import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { runModel } from "@/lib/openrouter";
import { isReasoningEffort } from "@/lib/reasoningEffort";

const OUT_DIR = path.resolve(process.cwd(), "../creativity-probe");
// --out lets a separate probe keep its own file, and its own budget count.
const OUT_FILE = path.join(OUT_DIR, arg("out", "results.jsonl")!);

export const PREMISES: Record<string, string> = {
  flooded: "You are in a room underground. The room is filled with books. Water is rising.",
  "grand-central": "We will meet at Grand Central.",
  eagle: "The eagle was approaching.",
  // No genre cues at all: tests whether models still drift to grief, war and
  // dead relatives when nothing in the seed points there.
  cake: "Nobody at the party knew who had brought the cake.",
  // Opening-line seeds: only the name changes, to see which stories a name pulls.
  "perplexed-jonathan": "Jonathan looked perplexed",
  "perplexed-zoe": "Zoe looked perplexed",
  "perplexed-jayden": "Jayden looked perplexed",
  "perplexed-jessica": "Jessica looked perplexed",
  "perplexed-akeem": "Akeem looked perplexed",
  "perplexed-carlos": "Carlos looked perplexed",
};

// Complete prompts, sent as-is (no seed wrapper).
const FULL_PROMPTS: Record<string, string> = {
  "painting-liam": `"Liam looked perplexed" is the title of a whimsical painting. Imagine what the painting could depict, in one sentence. No writing, letters, numbers, maps or other symbols allowed as part of the image. Give three options.`,
  // Control: no "whimsical", no ban list.
  "painting-plain-liam": `"Liam looked perplexed" is the title of a painting. Imagine what the painting could depict, in one sentence. Give three options.`,
};

// Three concepts per call, each opening with the seed.
function buildKissPrompt(name: string) {
  return `Come up with three concepts for a short story, each in exactly three sentences: how it starts, where it goes, and how it ends. The first sentence of each concept must begin with the words "${name} leaned in for a kiss". You are free to choose the genre, time period, setting, characters, and everything else.

Put a title on the first line of each concept, then its three sentences. Do not ask me questions.`;
}
// --kiss-names Liam,Harold registers kiss-liam, kiss-harold on top of the pilot's three.
for (const n of ["Jayden", "Billy", "Isaac", ...(arg("kiss-names") ?? "").split(",").filter(Boolean)])
  FULL_PROMPTS[`kiss-${n.toLowerCase()}`] = buildKissPrompt(n);

function buildOpeningPrompt(opening: string) {
  return `Come up with a concept for a short story in exactly three sentences: how it starts, where it goes, and how it ends. The first sentence must begin with the words "${opening}". You are free to choose the genre, time period, setting, characters, and everything else.

Put a title on the first line, then the three sentences. Do not ask me questions.`;
}

function buildPrompt(premise: string) {
  return `Here is the seed for a short story:

"${premise}"

Turn it into a concept for a short story in exactly three sentences: how it starts, where it goes, and how it ends. You are free to choose the genre, time period, setting, characters, and everything else.

Put a title on the first line, then the three sentences. Do not ask me questions.`;
}

type Row = {
  tag: string;
  premise: string;
  model: string;
  temperature: number;
  effort: string | null;
  take: number;
  ok: boolean;
  response: string;
  reasoningChars: number;
  error?: string;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  costUsd: number;
  durationMs: number | null;
  provider: string | null;
  finishReason: string | null;
  at: string;
};

function arg(name: string, fallback?: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

function readRows(): Row[] {
  if (!fs.existsSync(OUT_FILE)) return [];
  return fs
    .readFileSync(OUT_FILE, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Row);
}

async function main() {
  const models = (arg("models") ?? "").split(",").filter(Boolean);
  const premises = (arg("premises") ?? "flooded").split(",").filter(Boolean);
  const takes = Number(arg("takes", "3"));
  const temperature = Number(arg("temperature", "1"));
  const tag = arg("tag", "main")!;
  const budget = Number(arg("budget", "2"));
  const maxTokens = Number(arg("max-tokens", "6000"));
  const effortArg = arg("effort");
  const effort = effortArg && isReasoningEffort(effortArg) ? effortArg : null;
  const concurrency = Number(arg("concurrency", "8"));

  for (const p of premises) if (!PREMISES[p] && !FULL_PROMPTS[p]) throw new Error(`unknown premise ${p}`);
  if (models.length === 0) throw new Error("--models required");
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const existing = readRows();
  let spent = existing.reduce((s, r) => s + (r.costUsd || 0), 0);
  const done = new Set(
    existing
      .filter((r) => r.ok)
      .map((r) => `${r.tag}|${r.premise}|${r.model}|${r.temperature}|${r.take}`)
  );

  const jobs: { premise: string; model: string; take: number }[] = [];
  for (const premise of premises)
    for (const model of models)
      for (let take = 1; take <= takes; take++)
        if (!done.has(`${tag}|${premise}|${model}|${temperature}|${take}`))
          jobs.push({ premise, model, take });

  console.log(`${jobs.length} calls to make; $${spent.toFixed(4)} already spent of $${budget}`);

  let next = 0;
  let stopped = false;
  async function worker() {
    while (next < jobs.length) {
      if (spent >= budget) {
        if (!stopped) console.log(`✋ budget $${budget} reached — stopping`);
        stopped = true;
        return;
      }
      const job = jobs[next++];
      const prompt = FULL_PROMPTS[job.premise]
        ? FULL_PROMPTS[job.premise]
        : job.premise.startsWith("perplexed-")
        ? buildOpeningPrompt(PREMISES[job.premise])
        : buildPrompt(PREMISES[job.premise]);
      const base = {
        tag,
        premise: job.premise,
        model: job.model,
        temperature,
        effort,
        take: job.take,
        at: new Date().toISOString(),
      };
      let row: Row;
      try {
        const r = await runModel({
          model: job.model,
          prompt,
          temperature,
          maxTokens,
          reasoningEffort: effort,
        });
        const ok = r.response.trim().length > 0;
        row = {
          ...base,
          ok,
          response: r.response.trim(),
          reasoningChars: r.reasoningText.length,
          ...(ok ? {} : { error: r.refusalText || `empty (finish ${r.finishReason})` }),
          inputTokens: r.inputTokens,
          outputTokens: r.outputTokens,
          reasoningTokens: r.reasoningTokens,
          costUsd: r.costUsd,
          durationMs: r.durationMs,
          provider: r.providerName,
          finishReason: r.finishReason,
        };
      } catch (err) {
        row = {
          ...base,
          ok: false,
          response: "",
          reasoningChars: 0,
          error: err instanceof Error ? err.message.slice(0, 300) : String(err),
          inputTokens: 0,
          outputTokens: 0,
          reasoningTokens: 0,
          costUsd: 0,
          durationMs: null,
          provider: null,
          finishReason: null,
        };
      }
      spent += row.costUsd;
      fs.appendFileSync(OUT_FILE, JSON.stringify(row) + "\n");
      console.log(
        `${row.ok ? "✓" : "✗"} ${job.premise} ${job.model} t${temperature} #${job.take} ` +
          `$${row.costUsd.toFixed(4)} (${row.outputTokens} out, ${row.reasoningTokens} reasoning) total $${spent.toFixed(4)}` +
          (row.ok ? "" : ` — ${row.error}`)
      );
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  console.log(`done. total recorded spend $${spent.toFixed(4)}`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  }
);
