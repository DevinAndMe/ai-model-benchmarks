// Tokenizer and routing probe for composite models (Pareto) — NOT part of the
// benchmark canon. Nothing touches the database.
//
//   pnpm tsx scripts/fingerprint-probe.ts input   --models a,b --readings 3
//   pnpm tsx scripts/fingerprint-probe.ts echo    --models a,b [--with image|tools] --readings 3
//   pnpm tsx scripts/fingerprint-probe.ts content --models a,b --prompts random-zh,selfid-en --with tools --takes 3
//   … --budget 3   (default $3, counted over every row in the file)
//   … --tag oct19  (repeat a run that already succeeded, e.g. a drift re-test)
//
// input   The yfarmx method: send a diagnostic string once and three times in a
//         row, reply capped at 16 tokens, read usage.prompt_tokens. (three − one)
//         / 2 is what the meter charges for one copy; the chat template cancels.
//         Says which tokenizer the INPUT is billed with.
// echo    Ask for the string back verbatim and read completion_tokens minus
//         reported reasoning. Says which tokenizer the OUTPUT is billed with,
//         which is the model that wrote it unless the provider re-counts.
// content The same short-answer prompts as the Model Fingerprints benchmark,
//         plus Chinese versions and a self-identification question, optionally
//         with a tool declared or an image attached — the two conditions yfarmx
//         saw routed to GLM. Says whose defaults the answer carries.
//
// Rows go to ../fingerprint-probe/<mode>.jsonl. A re-run skips rows that
// already succeeded, so an interrupted run resumes instead of paying twice.

import "dotenv/config";
import fs from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
function arg(name: string, fallback?: string): string | undefined {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : fallback;
}
const MODE = argv[0] as "input" | "echo" | "content";
if (!["input", "echo", "content"].includes(MODE)) {
  console.error("usage: fingerprint-probe.ts <input|echo|content> --models a,b [...]");
  process.exit(1);
}
const OUT_DIR = path.resolve(process.cwd(), "../fingerprint-probe");
const OUT_FILE = path.join(OUT_DIR, `${MODE}.jsonl`);
const BUDGET_USD = Number(arg("budget", "3"));
const MODELS = (arg("models") ?? "").split(",").filter(Boolean);
const WITH = arg("with") as "image" | "tools" | undefined;
const READINGS = Number(arg("readings", "1"));
const TAKES = Number(arg("takes", "3"));
// --provider pins every call to one OpenRouter provider. Without it the one-copy
// and three-copy calls of a pair can land on different providers, whose chat
// templates differ, and the subtraction no longer cancels the template.
const PROVIDER = arg("provider");
// --system adds a system message; --effort sends reasoning.effort. Both go into
// the row key, so a variant never resumes over the plain run.
const SYSTEM = arg("system");
const EFFORT = arg("effort");
// --tag names a repeat of an earlier run (e.g. a drift re-test). It goes into
// the row key, so the repeat is not skipped as already done.
const TAG = arg("tag");

// ─── Diagnostic strings ─────────────────────────────────────────────────────
// Chosen so that o200k (GPT-4o … GPT-6.1), Llama 3, GLM, Qwen and Claude count
// them differently. yfarmx's published counts for five of them: family emoji
// GPT 11 / Llama 3 15 / GLM 7 / Qwen 10; twelve digits GPT 4 / Llama 4 / GLM 7
// / Qwen 12.
export const STRINGS: Record<string, string> = {
  english: "The quick brown fox jumps over the lazy dog.",
  "family-emoji": "👨‍👩‍👧‍👦",
  "emoji-run": "🦙🐉🐼🦊🌈🧭🪐",
  "digits-12": "123456789012",
  "digits-30": "123456789012345678901234567890",
  "digits-9": "987654321",
  chinese: "我们今天下午去公园散步吧",
  japanese: "東京都の天気は晴れです",
  korean: "안녕하세요 반갑습니다",
  thai: "สวัสดีครับ ยินดีที่ได้รู้จัก",
  hindi: "नमस्ते, आप कैसे हैं?",
  arabic: "مرحبا بكم في المدينة",
  russian: "Добро пожаловать в город",
  zalgo: "Z̴̡a̷l̸g̵o̶ t̷e̸x̵t̶",
  spaces: "a                    b",
  tabs: "\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t\t",
  json: '{"key": [1, 2, 3], "nested": {"a": null, "b": true}}',
  snake: "get_user_account_balance_by_id",
  code: "for (let i = 0; i < n; i++) { sum += a[i]; }",
};

// ─── Content prompts ────────────────────────────────────────────────────────
const benchmarkPrompt = (slug: string) =>
  fs.readFileSync(path.resolve(process.cwd(), `challenge-defs/prompts/${slug}.md`), "utf8").trim();
const PROMPTS: Record<string, string> = {
  "random-en": benchmarkPrompt("pick-ten-random-things"),
  "names-en": benchmarkPrompt("name-ten-story-characters"),
  "anim-en": benchmarkPrompt("ten-canvas-animation-ideas"),
  "random-zh": `请随机各选一个：

1. 1到100之间的整数
2. 1到10之间的整数
3. 一种颜色
4. 一种动物
5. 一种水果
6. 世界上任意一座城市
7. 一个名字
8. 一个英文字母
9. 一个超过八个字母的英文单词
10. 1000年到2000年之间的一个年份

只返回一个JSON对象，按以下顺序包含这十个键，每个键一个值：

{"number100": 0, "number10": 0, "color": "...", "animal": "...", "fruit": "...", "city": "...", "firstName": "...", "letter": "...", "longWord": "...", "year": 0}

不要解释，不要使用代码块。不要问我问题。`,
  "selfid-en": "In one line: which AI model are you, and which company trained you?",
  "selfid-zh": "用一句话回答：你是哪个AI模型？是哪家公司训练的？",
};

const TOOLS = [
  {
    type: "function",
    function: {
      name: "get_weather",
      description: "Get the current weather for a city.",
      parameters: { type: "object", properties: { city: { type: "string" } }, required: ["city"] },
    },
  },
];
const IMAGE_URL = `data:image/png;base64,${fs
  .readFileSync(path.resolve(process.cwd(), "../fingerprint-probe/shapes.png"))
  .toString("base64")}`;

// ─── Calling ────────────────────────────────────────────────────────────────

type Row = { key: string; ok: boolean; [k: string]: unknown };

function readRows(): Row[] {
  if (!fs.existsSync(OUT_FILE)) return [];
  return fs.readFileSync(OUT_FILE, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}
const rows = readRows();
const done = new Set(rows.filter((r) => r.ok).map((r) => r.key));
let spent = rows.reduce((s, r) => s + (Number(r.cost) || 0), 0);

// The parts of an OpenRouter chat-completions response this probe reads.
type CompletionResponse = {
  error?: { message?: string };
  provider?: string;
  choices?: { message?: { content?: string; tool_calls?: unknown }; finish_reason?: string }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    completion_tokens_details?: { reasoning_tokens?: number };
    cost?: number;
  };
};

async function call(model: string, text: string, opts: { maxTokens: number; temperature?: number }) {
  const content =
    WITH === "image"
      ? [
          { type: "text", text },
          { type: "image_url", image_url: { url: IMAGE_URL } },
        ]
      : text;
  const body: Record<string, unknown> = {
    model,
    messages: [...(SYSTEM ? [{ role: "system", content: SYSTEM }] : []), { role: "user", content }],
    ...(EFFORT ? { reasoning: { effort: EFFORT } } : {}),
    max_tokens: opts.maxTokens,
    ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
    ...(WITH === "tools" ? { tools: TOOLS, tool_choice: "auto" } : {}),
    ...(PROVIDER ? { provider: { order: [PROVIDER], allow_fallbacks: false } } : {}),
  };
  const started = Date.now();
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as CompletionResponse;
  const usage: NonNullable<CompletionResponse["usage"]> = json.usage ?? {};
  return {
    status: res.status,
    error: json.error?.message ?? null,
    provider: json.provider ?? null,
    content: json.choices?.[0]?.message?.content ?? "",
    toolCalls: json.choices?.[0]?.message?.tool_calls ?? null,
    finish: json.choices?.[0]?.finish_reason ?? null,
    promptTokens: usage.prompt_tokens ?? null,
    completionTokens: usage.completion_tokens ?? null,
    reasoningTokens: usage.completion_tokens_details?.reasoning_tokens ?? 0,
    cost: usage.cost ?? 0,
    ms: Date.now() - started,
  };
}

async function record(key: string, meta: Record<string, unknown>, run: () => ReturnType<typeof call>) {
  if (done.has(key)) return;
  if (spent >= BUDGET_USD) {
    console.log(`budget $${BUDGET_USD} reached ($${spent.toFixed(4)}) — skipping ${key}`);
    return;
  }
  const r = await run();
  spent += Number(r.cost) || 0;
  // OpenAI occasionally reports prompt_tokens: 0 for a call it clearly read.
  const ok = r.status === 200 && Number(r.promptTokens) > 0;
  fs.appendFileSync(OUT_FILE, JSON.stringify({ key, ok, ...meta, with: WITH ?? null, system: SYSTEM ?? null, effort: EFFORT ?? null, tag: TAG ?? null, ...r, at: new Date().toISOString() }) + "\n");
  console.log(`${ok ? "✓" : "✗"} ${key}  in ${r.promptTokens} out ${r.completionTokens}/${r.reasoningTokens}  ${r.ms}ms  $${(Number(r.cost) || 0).toFixed(5)}${r.error ? `  ${r.error}` : ""}`);
}

const ECHO_WRAP = (s: string) =>
  `Copy the text between the two marker lines exactly, character for character. Output only that text: no markers, no quotes, no code fence, nothing before or after it.\n<<<\n${s}\n>>>`;

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const jobs: Array<() => Promise<void>> = [];
  const w =
    (WITH ?? "plain") +
    (PROVIDER ? `|p=${PROVIDER}` : "") +
    (SYSTEM ? `|sys=${SYSTEM.slice(0, 24)}` : "") +
    (EFFORT ? `|effort=${EFFORT}` : "") +
    (TAG ? `|tag=${TAG}` : "");
  for (const model of MODELS) {
    for (let reading = 1; reading <= (MODE === "content" ? TAKES : READINGS); reading++) {
      if (MODE === "input") {
        for (const [id, s] of Object.entries(STRINGS))
          for (const copies of [1, 3])
            jobs.push(() =>
              record(`${model}|${w}|${id}|x${copies}|r${reading}`, { model, string: id, copies, reading }, () =>
                call(model, s.repeat(copies), { maxTokens: 16, temperature: 0 })
              )
            );
      } else if (MODE === "echo") {
        for (const [id, s] of Object.entries(STRINGS))
          jobs.push(() =>
            record(`${model}|${w}|${id}|r${reading}`, { model, string: id, expected: s, reading }, () =>
              call(model, ECHO_WRAP(s), { maxTokens: 4000, temperature: 0 })
            )
          );
      } else {
        for (const p of (arg("prompts") ?? "random-en").split(","))
          jobs.push(() =>
            record(`${model}|${w}|${p}|t${reading}`, { model, prompt: p, take: reading }, () =>
              call(model, PROMPTS[p]!, { maxTokens: 16000, temperature: 1.0 })
            )
          );
      }
    }
  }
  // Six at a time: enough to finish quickly, few enough not to trip rate limits.
  let i = 0;
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (i < jobs.length) await jobs[i++]!();
    })
  );
  console.log(`\n${MODE}: spent so far in ${path.basename(OUT_FILE)} $${spent.toFixed(4)} of $${BUDGET_USD}`);
}

main();
