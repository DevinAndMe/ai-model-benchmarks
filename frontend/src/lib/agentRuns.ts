// Agent runs: long, multi-turn coding sessions run OUTSIDE this app, set up and
// judged from inside it. Design doc: docs/design/20261005_AGENTIC_CODING_RUNS.md (repo root).
//
// The one-shot code challenges ask a model for a whole page in one API call.
// The frontier models have mostly stopped failing those. An agent run instead
// hands each model an identical copy of a real repository and lets it work in
// an agent harness (OpenCode) for as long as it takes, with a human operator in
// the loop. This app does the parts that can be automated:
//
//   setup    copy the source repo into one identical folder per model, outside
//            this repo, and write a launch script per folder
//   (launch) the operator starts each session by hand — a button can open the
//            terminal, but the conversation is the operator's
//   collect  read each folder's OpenCode session back out, diff the folder
//            against the baseline, run the plan's checks
//   judge    one judge-model call per folder: task + transcript + diff + checks
//   ingest   write each folder as an ordinary Run (provider "external"), all of
//            them grouped under one arenaSessionId like any other round
//
// This module holds what both the CLI (scripts/agent-run.ts) and the admin
// page need: the plan shape and its validation, where things live on disk, and
// the manifest. It never touches the database or OpenRouter, so the page can
// import it without pulling either in.

import fs from "node:fs";
import path from "node:path";

// ─── Where things live ──────────────────────────────────────────────────────

/** frontend/ — both `next dev` and the scripts run with this as cwd. */
export const FRONTEND_DIR = process.cwd();
export const PLANS_DIR = path.join(FRONTEND_DIR, "agent-plans");
/** Job logs and job state for runs started from the UI. Gitignored with the rest of data/. */
export const JOBS_DIR = path.join(FRONTEND_DIR, "data", "agent-runs");

/**
 * Default parent folder for run directories: a sibling of the repo, so the
 * clones are never inside this git tree (or inside any watcher Next.js runs).
 * Override with AGENT_WORK_ROOT or a plan's `workRoot`.
 */
export function defaultWorkRoot(): string {
  return (
    process.env.AGENT_WORK_ROOT ||
    path.resolve(FRONTEND_DIR, "..", "..", "johanna-benchmarks-agent-runs")
  );
}

export const BASELINE_REF = "refs/agent-run/baseline";

/** `openai/gpt-6.1-sol` → `openai__gpt-6.1-sol`, safe as a folder name on Windows. */
export function modelSlug(model: string): string {
  return model.replace(/[/:]/g, "__").replace(/[^A-Za-z0-9._-]/g, "-");
}

/** A plan's id is its file name without `.json`. Also the run directory's name. */
export function isPlanId(id: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id) && !id.includes("..");
}

// ─── The plan file ──────────────────────────────────────────────────────────

export type AgentCheck = {
  name: string;
  /** Run through the shell, in the model's folder, after the session. */
  command: string;
  timeoutSec?: number;
};

export type AgentPlan = {
  name: string;
  /** Slug of the Challenge this round belongs to. Its opening prompt is the task. */
  challenge: string;
  /**
   * Folder holding the repository every model starts from. Never written to.
   * Absolute, or relative to frontend/.
   */
  source: string;
  /** Parent of the run directory. Default: defaultWorkRoot(). */
  workRoot?: string;
  /** File/folder names skipped at any depth when copying the source. */
  exclude?: string[];
  /** Run in each model's folder after the copy, e.g. "pnpm install". */
  setupCommands?: string[];
  /** Tool for the plain-string lineup entries. Default "opencode". */
  harness?: Harness;
  /**
   * The OpenCode provider the plain-string lineup ids belong to. Default
   * "openrouter", where ids are "vendor/model". Any other provider OpenCode
   * knows works too — the smoke plan uses "opencode" for its free models.
   */
  provider?: string;
  /**
   * One folder each. A string is an OpenCode model id (plan-level harness and
   * provider); an object names its own tool — see LineupEntry.
   */
  lineup: Array<string | LineupEntry>;
  /** Passed to OpenCode as --variant for the plain-string entries. */
  variant?: string;
  /** Operator nudges every model may be given, so steering stays comparable. */
  followUps?: string[];
  checks?: AgentCheck[];
  /**
   * Files the task asks every agent to produce, relative to its folder. A
   * trailing `*` in the last segment matches a whole directory level
   * ("screenshots/*.png"). Collected into _results and attached to the Run:
   * HTML renders live, Markdown and text inline, images through S3.
   */
  outputs?: string[];
  /** Judge model. Default: Challenge.reviewModel → Benchmark.reviewModel → fallback. */
  judge?: string;
  judgeMaxTokens?: number;
  judgeEffort?: string;
  /** Refuse to judge when the worst-case estimate for the whole plan exceeds this. */
  maxJudgeSpendUsd?: number;
};

// ─── Tools (harnesses) ──────────────────────────────────────────────────────
//
// OpenCode runs any model through OpenRouter and bills per token. The vendors'
// own CLIs run on subscriptions already paid for. Each vendor CLI is started
// with its own settings folder (CLAUDE_CONFIG_DIR / CODEX_HOME /
// GEMINI_CLI_HOME), shared by every run on this machine: the operator logs in
// there once, and the global instruction files of everyday use
// (~/.claude/CLAUDE.md, ~/.codex/AGENTS.md, ~/.gemini/GEMINI.md) never reach a
// benchmark session.

export const HARNESSES = ["opencode", "claude-code", "codex", "gemini-cli"] as const;
export type Harness = (typeof HARNESSES)[number];

export type LineupEntry = {
  harness: Harness;
  /** What the tool's --model flag gets: "opus", "gpt-6.1-sol", "gemini-3.8-pro", "openai/gpt-6.1-sol" … */
  model: string;
  /** OpenCode only: the provider for this entry. Default: the plan's, else "openrouter". */
  provider?: string;
  /** Folder and manifest key. Default "<harness>/<model>"; plain-string entries use the model id. */
  id?: string;
  /** Run.model in the database. Default: the OpenRouter id for OpenCode+OpenRouter, else "<harness>/<model>". */
  recordAs?: string;
  /** opencode: --variant · claude-code: --effort · codex: -c model_reasoning_effort=… · gemini-cli: not supported. */
  effort?: string;
  /** Extra flags appended to the tool's command line, e.g. ["--permission-mode", "acceptEdits"]. */
  args?: string[];
  /** Substring every model in the session must contain; anything else is reported as another model answering. */
  expectModel?: string;
  /** Default "api" for OpenCode, "subscription" for the vendor CLIs. */
  billing?: "api" | "subscription";
};

/** A lineup entry with every default filled in. */
export type Entrant = {
  id: string;
  harness: Harness;
  model: string;
  provider: string | null;
  recordAs: string;
  effort: string | null;
  args: string[];
  expectModel: string | null;
  billing: "api" | "subscription";
};

export function entrants(plan: AgentPlan): Entrant[] {
  return plan.lineup.map((raw) => {
    const e: LineupEntry = typeof raw === "string" ? { harness: plan.harness ?? "opencode", model: raw } : raw;
    const provider = e.harness === "opencode" ? (e.provider ?? plan.provider ?? "openrouter") : null;
    const plain = typeof raw === "string";
    return {
      id: e.id ?? (plain ? raw : `${e.harness}/${e.model}`),
      harness: e.harness,
      model: e.model,
      provider,
      recordAs:
        e.recordAs ??
        (e.harness === "opencode"
          ? provider === "openrouter"
            ? e.model
            : `${provider}/${e.model}`
          : `${e.harness}/${e.model}`),
      effort: e.effort ?? (plain && e.harness === "opencode" ? (plan.variant ?? null) : null),
      args: e.args ?? [],
      // A full OpenCode id is checkable as given; a vendor CLI alias ("opus") is not.
      expectModel: e.expectModel ?? (e.harness === "opencode" ? `${provider}/${e.model}` : null),
      billing: e.billing ?? (e.harness === "opencode" ? "api" : "subscription"),
    };
  });
}

/** The entrant ids, in lineup order — the keys of manifest.entrants. */
export function entrantIds(plan: AgentPlan): string[] {
  return entrants(plan).map((e) => e.id);
}

/**
 * The settings folder a vendor CLI runs with, shared across all plans so the
 * login happens once. Lives beside the run folders, outside this repo.
 */
export function harnessHome(harness: Harness): string {
  return path.join(defaultWorkRoot(), "_harness-homes", harness);
}

export const DEFAULT_EXCLUDE = ["node_modules", ".next", ".turbo", ".vercel", ".cache"];
export const DEFAULT_JUDGE_MAX_TOKENS = 32000;
export const DEFAULT_MAX_JUDGE_SPEND_USD = 3;
export const DEFAULT_CHECK_TIMEOUT_SEC = 600;

const PLAN_KEYS = new Set([
  "name",
  "challenge",
  "source",
  "workRoot",
  "exclude",
  "setupCommands",
  "harness",
  "provider",
  "lineup",
  "variant",
  "followUps",
  "checks",
  "outputs",
  "judge",
  "judgeMaxTokens",
  "judgeEffort",
  "maxJudgeSpendUsd",
]);

const isComment = (k: string) => k.startsWith("_") || k.endsWith("__comment");

function closestKey(key: string): string | null {
  const lower = key.toLowerCase();
  for (const k of PLAN_KEYS) if (k.toLowerCase() === lower) return k;
  for (const k of PLAN_KEYS) {
    if (k.toLowerCase().startsWith(lower.slice(0, 4)) && Math.abs(k.length - key.length) <= 2) {
      return k;
    }
  }
  return null;
}

const stringList = (v: unknown) =>
  Array.isArray(v) && v.every((s) => typeof s === "string" && s.trim().length > 0);

/**
 * Every problem with a plan, or none. Like batchPlanShape: a misspelled key is
 * an error rather than a silently ignored setting, because the file is the
 * record of what was asked for.
 */
export function planProblems(raw: unknown): string[] {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return ["the plan must be a JSON object"];
  }
  const p = raw as Record<string, unknown>;
  const problems: string[] = [];

  for (const key of Object.keys(p)) {
    if (PLAN_KEYS.has(key) || isComment(key)) continue;
    const guess = closestKey(key);
    problems.push(`unknown key "${key}"${guess ? ` — did you mean "${guess}"?` : ""}`);
  }

  for (const key of ["name", "challenge", "source"] as const) {
    if (typeof p[key] !== "string" || !(p[key] as string).trim()) {
      problems.push(`"${key}" is required and must be a non-empty string`);
    }
  }
  if (p.workRoot !== undefined && (typeof p.workRoot !== "string" || !path.isAbsolute(p.workRoot))) {
    problems.push(`"workRoot" must be an absolute path`);
  }

  if (p.provider !== undefined && (typeof p.provider !== "string" || !/^[a-z0-9-]+$/i.test(p.provider))) {
    problems.push(`"provider" must be an OpenCode provider id such as "openrouter"`);
  }
  const isHarness = (h: unknown): h is Harness => typeof h === "string" && (HARNESSES as readonly string[]).includes(h);
  if (p.harness !== undefined && !isHarness(p.harness)) {
    problems.push(`"harness" must be one of ${HARNESSES.join(", ")}`);
  }
  const planHarness = isHarness(p.harness) ? p.harness : "opencode";
  const onOpenRouter = (p.provider ?? "openrouter") === "openrouter";

  if (!Array.isArray(p.lineup) || p.lineup.length === 0) {
    problems.push(`"lineup" must be a non-empty list of model ids or { harness, model } entries`);
  } else {
    const ENTRY_KEYS = new Set(["harness", "model", "provider", "id", "recordAs", "effort", "args", "expectModel", "billing"]);
    p.lineup.forEach((e, i) => {
      const where = `lineup[${i}]`;
      if (typeof e === "string") {
        if (!e.trim() || /\s/.test(e)) problems.push(`${where} must be a model id without spaces`);
        else if (planHarness === "opencode" && onOpenRouter && !/^[^\s/]+\/\S+$/.test(e)) {
          problems.push(`${where} "${e}" is not a "vendor/model" OpenRouter id`);
        }
        return;
      }
      if (typeof e !== "object" || e === null || Array.isArray(e)) {
        problems.push(`${where} must be a string or { harness, model, … }`);
        return;
      }
      const o = e as Record<string, unknown>;
      for (const k of Object.keys(o)) {
        if (!ENTRY_KEYS.has(k) && !isComment(k)) problems.push(`${where}: unknown key "${k}" (allowed: ${[...ENTRY_KEYS].join(", ")})`);
      }
      if (!isHarness(o.harness)) problems.push(`${where}.harness must be one of ${HARNESSES.join(", ")}`);
      if (typeof o.model !== "string" || !o.model.trim() || /\s/.test(o.model)) {
        problems.push(`${where}.model must be a model name without spaces`);
      }
      for (const k of ["provider", "id", "recordAs", "effort", "expectModel"]) {
        if (o[k] !== undefined && (typeof o[k] !== "string" || !(o[k] as string).trim())) {
          problems.push(`${where}.${k} must be a non-empty string`);
        }
      }
      if (o.provider !== undefined && o.harness !== "opencode") problems.push(`${where}.provider only applies to opencode`);
      if (o.args !== undefined && !stringList(o.args)) problems.push(`${where}.args must be a list of strings`);
      if (o.billing !== undefined && o.billing !== "api" && o.billing !== "subscription") {
        problems.push(`${where}.billing must be "api" or "subscription"`);
      }
      if (o.effort !== undefined && o.harness === "gemini-cli") {
        problems.push(`${where}.effort: gemini-cli has no effort flag — put one in "args" if a future version adds it`);
      }
    });
    if (problems.length === 0) {
      const ids = entrantIds(raw as AgentPlan);
      const dupes = ids.filter((m, i) => ids.indexOf(m) !== i);
      if (dupes.length) problems.push(`"lineup" names ${[...new Set(dupes)].join(", ")} more than once — give one an "id"`);
      const slugs = ids.map(modelSlug);
      if (new Set(slugs).size !== slugs.length) {
        problems.push(`two lineup entries map to the same folder name — give one an "id"`);
      }
    }
  }

  for (const key of ["exclude", "setupCommands", "followUps", "outputs"] as const) {
    if (p[key] !== undefined && !stringList(p[key])) problems.push(`"${key}" must be a list of strings`);
  }
  if (Array.isArray(p.outputs)) {
    for (const o of p.outputs as string[]) {
      if (path.isAbsolute(o) || o.split(/[\\/]/).includes("..")) problems.push(`outputs: "${o}" must be a path inside the folder`);
      if (o.split(/[\\/]/).slice(0, -1).some((seg) => seg.includes("*"))) {
        problems.push(`outputs: "${o}" — only the last segment may contain *`);
      }
    }
  }
  for (const key of ["variant", "judge", "judgeEffort"] as const) {
    if (p[key] !== undefined && (typeof p[key] !== "string" || !(p[key] as string).trim())) {
      problems.push(`"${key}" must be a non-empty string`);
    }
  }
  if (p.judge !== undefined && typeof p.judge === "string" && !/^[^\s/]+\/\S+$/.test(p.judge)) {
    problems.push(`"judge" must be a "vendor/model" id`);
  }
  for (const key of ["judgeMaxTokens", "maxJudgeSpendUsd"] as const) {
    const v = p[key];
    if (v !== undefined && (typeof v !== "number" || !Number.isFinite(v) || v <= 0)) {
      problems.push(`"${key}" must be a positive number`);
    }
  }

  if (p.checks !== undefined) {
    if (!Array.isArray(p.checks)) {
      problems.push(`"checks" must be a list of { name, command, timeoutSec? }`);
    } else {
      p.checks.forEach((c, i) => {
        const ok =
          typeof c === "object" &&
          c !== null &&
          typeof (c as AgentCheck).name === "string" &&
          typeof (c as AgentCheck).command === "string" &&
          (c as AgentCheck).command.trim().length > 0 &&
          ((c as AgentCheck).timeoutSec === undefined ||
            (typeof (c as AgentCheck).timeoutSec === "number" && (c as AgentCheck).timeoutSec! > 0));
        if (!ok) problems.push(`checks[${i}] must be { "name": string, "command": string, "timeoutSec"?: number }`);
      });
    }
  }
  return problems;
}

export type LoadedPlan = { id: string; file: string; plan: AgentPlan };

export function planFile(id: string): string {
  return path.join(PLANS_DIR, `${id}.json`);
}

/** Read and validate a plan by id or by path. Throws with every problem listed. */
export function loadPlan(idOrPath: string): LoadedPlan {
  const file =
    idOrPath.endsWith(".json") || idOrPath.includes("/") || idOrPath.includes("\\")
      ? path.resolve(FRONTEND_DIR, idOrPath)
      : planFile(idOrPath);
  const id = path.basename(file, ".json");
  if (!isPlanId(id)) throw new Error(`plan file name "${id}" must be letters, digits, ".", "_" or "-"`);
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    throw new Error(`cannot read ${file}: ${err instanceof Error ? err.message : String(err)}`);
  }
  const problems = planProblems(raw);
  if (problems.length) throw new Error(`${file}:\n  - ${problems.join("\n  - ")}`);
  return { id, file, plan: raw as AgentPlan };
}

/** Every plan in agent-plans/, valid or not — the page shows the broken ones with their problem. */
export function listPlans(): Array<{ id: string; file: string; plan?: AgentPlan; error?: string }> {
  if (!fs.existsSync(PLANS_DIR)) return [];
  return fs
    .readdirSync(PLANS_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => {
      const id = path.basename(f, ".json");
      try {
        const loaded = loadPlan(path.join(PLANS_DIR, f));
        return { id, file: loaded.file, plan: loaded.plan };
      } catch (err) {
        return { id, file: path.join(PLANS_DIR, f), error: err instanceof Error ? err.message : String(err) };
      }
    });
}

/** The source folder, resolved. */
export function sourceDir(plan: AgentPlan): string {
  return path.resolve(FRONTEND_DIR, plan.source);
}

/** What OpenCode is told to run: "openrouter/openai/gpt-6.1-sol". */
export function opencodeModel(e: Entrant): string {
  return `${e.provider ?? "openrouter"}/${e.model}`;
}

// ─── The run directory ──────────────────────────────────────────────────────

export type RunPaths = {
  runDir: string;
  pristineDir: string;
  harnessDir: string;
  resultsDir: string;
  manifestFile: string;
  taskFile: string;
  entrantDir: (model: string) => string;
  entrantResults: (model: string) => string;
  configFile: (model: string) => string;
  launchScript: (model: string) => string;
};

export function runPaths(id: string, plan: AgentPlan): RunPaths {
  const runDir = path.join(plan.workRoot ?? defaultWorkRoot(), id);
  const harnessDir = path.join(runDir, "_harness");
  const resultsDir = path.join(runDir, "_results");
  return {
    runDir,
    pristineDir: path.join(runDir, "_pristine"),
    harnessDir,
    resultsDir,
    manifestFile: path.join(runDir, "manifest.json"),
    taskFile: path.join(harnessDir, "TASK.md"),
    entrantDir: (m) => path.join(runDir, modelSlug(m)),
    entrantResults: (m) => path.join(resultsDir, modelSlug(m)),
    configFile: (m) => path.join(harnessDir, `opencode.${modelSlug(m)}.json`),
    launchScript: (m) => path.join(harnessDir, `launch.${modelSlug(m)}.ps1`),
  };
}

const norm = (p: string) => path.resolve(p).toLowerCase().replace(/[\\/]+$/, "");
/** Is `child` the same as or inside `parent`? Case-insensitive, for Windows. */
export function isInside(child: string, parent: string): boolean {
  const c = norm(child);
  const p = norm(parent);
  return c === p || c.startsWith(p + path.sep.toLowerCase()) || c.startsWith(p + "/");
}

// ─── The manifest ───────────────────────────────────────────────────────────

export type ToolCount = Record<string, number>;

/** What `collect` learned about one folder. Small: the big files sit next to it in _results/. */
export type CollectedSummary = {
  sessionIds: string[];
  /** provider/model pairs that actually answered — checked against the plan. */
  modelsSeen: string[];
  modelMismatch: boolean;
  userTurns: number;
  assistantMessages: number;
  toolCalls: number;
  toolsByName: ToolCount;
  toolErrors: number;
  tokens: { input: number; output: number; reasoning: number; cacheRead: number; cacheWrite: number };
  costUsd: number;
  firstAt: string | null;
  lastAt: string | null;
  /** Sum of the time assistant messages spent generating. */
  activeMs: number;
  diff: { files: number; insertions: number; deletions: number; binary: number };
  checks: Array<{ name: string; command: string; exitCode: number | null; timedOut: boolean; durationMs: number }>;
  warnings: string[];
  harness?: Harness;
  billing?: "api" | "subscription";
  /**
   * For a subscription run: what the same tokens would have cost at the
   * OpenRouter catalog price of `recordAs`, when the catalog has it. Null when
   * it doesn't. Never written to Run.totalCostUsd — nothing was paid per token.
   */
  apiEquivalentUsd?: number | null;
  /** The plan's `outputs` that existed in the folder, relative paths. */
  outputs?: Array<{ path: string; bytes: number }>;
};

export type JudgeSummary = {
  model: string;
  verdict: "solved" | "partly" | "not solved" | string;
  score: number | null;
  summary: string;
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  quotesKept: number;
  quotesDropped: number;
  truncatedReply: boolean;
};

export type EntrantState = {
  model: string;
  dir: string;
  setupAt?: string;
  setupCommands?: Array<{ command: string; exitCode: number | null; durationMs: number }>;
  launchedAt?: string;
  collectedAt?: string;
  collected?: CollectedSummary;
  judgedAt?: string;
  judge?: JudgeSummary;
  ingestedAt?: string;
  runId?: string;
  error?: string;
};

export type AgentManifest = {
  version: 1;
  plan: string;
  planName: string;
  createdAt: string;
  updatedAt: string;
  source: string;
  runDir: string;
  baselineCommit: string;
  /** True when the source was not a git repo and setup made one. */
  initializedGit: boolean;
  challenge: { id: string; slug: string; title: string; versionId: string; version: string };
  /** Groups the ingested runs into one round, like any Arena fan-out. */
  arenaSessionId: string;
  entrants: Record<string, EntrantState>;
};

export function readManifest(paths: Pick<RunPaths, "manifestFile">): AgentManifest | null {
  try {
    return JSON.parse(fs.readFileSync(paths.manifestFile, "utf8")) as AgentManifest;
  } catch {
    return null;
  }
}

/** Atomic enough for one writer: write a temp file, then rename over. */
export function writeManifest(paths: Pick<RunPaths, "manifestFile">, manifest: AgentManifest): void {
  manifest.updatedAt = new Date().toISOString();
  const tmp = `${paths.manifestFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, paths.manifestFile);
}

// ─── Jobs started from the UI ───────────────────────────────────────────────

export const AGENT_ACTIONS = ["setup", "collect", "judge", "ingest", "finish"] as const;
export type AgentAction = (typeof AGENT_ACTIONS)[number];

export type AgentJob = {
  plan: string;
  action: AgentAction | "launch";
  args: string[];
  pid: number | null;
  startedAt: string;
  endedAt?: string;
  exitCode?: number | null;
  logFile: string;
};

export function jobFile(planId: string): string {
  return path.join(JOBS_DIR, `${planId}.job.json`);
}

export function readJob(planId: string): AgentJob | null {
  try {
    return JSON.parse(fs.readFileSync(jobFile(planId), "utf8")) as AgentJob;
  } catch {
    return null;
  }
}

export function isPidAlive(pid: number | null | undefined): boolean {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM means it exists but belongs to someone else — still alive.
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The last `bytes` of a log, decoded. */
export function tailFile(file: string, bytes = 16000): string {
  try {
    const stat = fs.statSync(file);
    const start = Math.max(0, stat.size - bytes);
    const fd = fs.openSync(file, "r");
    try {
      const buf = Buffer.alloc(stat.size - start);
      fs.readSync(fd, buf, 0, buf.length, start);
      return buf.toString("utf8");
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return "";
  }
}
