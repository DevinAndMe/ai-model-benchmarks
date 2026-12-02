// Tables for scripts/fingerprint-probe.ts. Reads ../fingerprint-probe/*.jsonl.
//
//   pnpm tsx scripts/fingerprint-probe-report.ts input  [--with plain|image|tools]
//   pnpm tsx scripts/fingerprint-probe-report.ts echo   [--with plain|image|tools]
//   pnpm tsx scripts/fingerprint-probe-report.ts content [--with plain|image|tools] [--prompt random-zh]
//
// input/echo: one column per model (and per reading for Pareto), one row per
// diagnostic string, then for every Pareto reading the number of strings on
// which it bills exactly what each reference model bills. A tokenizer is
// identified by agreeing on all of the strings that separate the families,
// not by agreeing on most of them: English text costs about the same everywhere.

import fs from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const arg = (n: string) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const MODE = argv[0]!;
const WITH = arg("with") ?? "plain";
const DIR = path.resolve(process.cwd(), "../fingerprint-probe");

// One line of ../fingerprint-probe/<mode>.jsonl as fingerprint-probe.ts writes
// it, typed the way this report reads it. input and echo rows carry string,
// copies (input only), expected (echo only) and reading; content rows carry
// prompt and take. promptTokens is null on a failed call, and the input table
// skips rows without a positive count.
type ProbeRow = {
  key: string;
  ok: boolean;
  model: string;
  with: string | null;
  provider: string | null;
  content: string;
  toolCalls: unknown;
  promptTokens: number;
  completionTokens: number;
  reasoningTokens: number | null;
  ms: number;
  string: string;
  copies: number;
  expected?: string;
  reading: number;
  prompt: string;
  take: number;
};

const allRows = fs
  .readFileSync(path.join(DIR, `${MODE}.jsonl`), "utf8")
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l) as ProbeRow)
  .filter((r) => r.ok && (r.with ?? "plain") === WITH);
// A model re-run pinned to one provider (key has "|p=") supersedes its unpinned rows.
const pinned = new Set(allRows.filter((r) => String(r.key).includes("|p=")).map((r) => r.model));
const rows = allRows.filter((r) => !pinned.has(r.model) || String(r.key).includes("|p="));

const short = (m: string) => m.split("/")[1]!.replace(/-instruct$/, "");
const isTarget = (m: string) => m.startsWith("unbiased/");

/** column label → string id → count */
function tokenTable(): Map<string, Map<string, number | string>> {
  const cols = new Map<string, Map<string, number | string>>();
  const put = (col: string, id: string, v: number | string) => {
    if (!cols.has(col)) cols.set(col, new Map());
    cols.get(col)!.set(id, v);
  };
  if (MODE === "input") {
    const by = new Map<string, ProbeRow>();
    for (const r of rows) by.set(`${r.model}|${r.string}|${r.copies}|${r.reading}|${r.provider}`, r);
    for (const r of rows.filter((r) => r.copies === 1)) {
      const three = by.get(`${r.model}|${r.string}|3|${r.reading}|${r.provider}`);
      if (!three || !(r.promptTokens > 0) || !(three.promptTokens > 0)) continue;
      const col = isTarget(r.model) || r.reading > 1 ? `${short(r.model)} r${r.reading}` : short(r.model);
      put(col, r.string, (three.promptTokens - r.promptTokens) / 2);
    }
  } else {
    for (const r of rows) {
      const col = isTarget(r.model) ? `${short(r.model)} r${r.reading}` : short(r.model);
      const exact = String(r.content).trim() === String(r.expected).trim();
      const n = r.completionTokens - (r.reasoningTokens ?? 0);
      put(col, r.string, exact ? n : `${n}*`);
    }
  }
  return cols;
}

function main() {
  if (MODE === "content") return content();
  const cols = tokenTable();
  const names = [...cols.keys()].sort((a, b) => Number(isTarget("unbiased/" + b)) - Number(isTarget("unbiased/" + a)));
  const ids = [...new Set(rows.map((r) => r.string as string))];
  const w = 11;
  console.log(
    `\n${MODE} · ${WITH} · ${MODE === "input" ? "billed input tokens per copy, (three copies − one) / 2" : "billed output tokens minus reported reasoning; * = not an exact copy"}\n`
  );
  console.log("".padEnd(14) + names.map((n) => n.slice(0, w - 1).padStart(w)).join(""));
  for (const id of ids) console.log(id.padEnd(14) + names.map((n) => String(cols.get(n)!.get(id) ?? "—").padStart(w)).join(""));

  const targets = names.filter((n) => n.startsWith("pareto"));
  const refs = names.filter((n) => !n.startsWith("pareto"));
  console.log(`\nStrings on which each Pareto reading bills exactly what the reference bills (of the strings both have)`);
  console.log("".padEnd(18) + refs.map((n) => n.slice(0, w - 1).padStart(w)).join(""));
  for (const t of targets) {
    const cells = refs.map((ref) => {
      const both = ids.filter((id) => typeof cols.get(t)!.get(id) === "number" && typeof cols.get(ref)!.get(id) === "number");
      const same = both.filter((id) => cols.get(t)!.get(id) === cols.get(ref)!.get(id)).length;
      return `${same}/${both.length}`.padStart(w);
    });
    console.log(t.padEnd(18) + cells.join(""));
  }
}

function content() {
  const prompt = arg("prompt") ?? "random-en";
  const sel = rows.filter((r) => r.prompt === prompt);
  console.log(`\ncontent · ${WITH} · ${prompt}\n`);
  for (const r of sel.sort((a, b) => a.model.localeCompare(b.model) || a.take - b.take)) {
    const text = String(r.content).replace(/\s+/g, " ").trim();
    const tools = r.toolCalls ? ` [tool call: ${JSON.stringify(r.toolCalls).slice(0, 80)}]` : "";
    console.log(
      `${short(r.model).padEnd(26)} t${r.take}  ${String(r.completionTokens).padStart(5)}/${String(r.reasoningTokens).padEnd(5)} ${String(Math.round(r.ms / 1000)).padStart(3)}s  ${text.slice(0, 230)}${tools}`
    );
  }
}

main();
