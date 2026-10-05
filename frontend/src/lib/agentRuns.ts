// Agent runs: long, multi-turn coding sessions run OUTSIDE this app, set up and
// judged from inside it. Design doc: 20261005_AGENTIC_CODING_RUNS.md (repo root).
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
  harness?: "opencode";
  /**
   * The OpenCode provider the lineup ids belong to. Default "openrouter", where
   * ids are "vendor/model". Any other provider OpenCode knows works too — the
   * smoke plan uses "opencode" for its free models.
   */
  provider?: string;
  /** Model ids for that provider, one folder each. */
  lineup: string[];
  /** Passed to OpenCode as --variant (provider-specific effort: low/high/max…). */
  variant?: string;
  /** Operator nudges every model may be given, so steering stays comparable. */
  followUps?: string[];
  checks?: AgentCheck[];
  /** Judge model. Default: Challenge.reviewModel → Benchmark.reviewModel → fallback. */
  judge?: string;
  judgeMaxTokens?: number;
  judgeEffort?: string;
  /** Refuse to judge when the worst-case estimate for the whole plan exceeds this. */
  maxJudgeSpendUsd?: number;
};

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
  const onOpenRouter = (p.provider ?? "openrouter") === "openrouter";
  if (!stringList(p.lineup) || (p.lineup as string[]).length === 0) {
    problems.push(`"lineup" must be a non-empty list of model ids`);
  } else {
    const ids = p.lineup as string[];
    const bad = ids.filter((m) => (onOpenRouter ? !/^[^\s/]+\/\S+$/.test(m) : /\s/.test(m)));
    if (bad.length) {
      problems.push(
        `"lineup" has entries that are not ${onOpenRouter ? '"vendor/model" ids' : "model ids"}: ${bad.join(", ")}`
      );
    }
    const dupes = ids.filter((m, i) => ids.indexOf(m) !== i);
    if (dupes.length) problems.push(`"lineup" names ${[...new Set(dupes)].join(", ")} more than once`);
    const slugs = ids.map(modelSlug);
    if (new Set(slugs).size !== slugs.length) {
      problems.push(`two lineup ids map to the same folder name — rename one`);
    }
  }

  for (const key of ["exclude", "setupCommands", "followUps"] as const) {
    if (p[key] !== undefined && !stringList(p[key])) problems.push(`"${key}" must be a list of strings`);
  }
  if (p.harness !== undefined && p.harness !== "opencode") {
    problems.push(`"harness" must be "opencode" (the only one supported so far)`);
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
export function harnessModel(plan: AgentPlan, model: string): string {
  return `${plan.provider ?? "openrouter"}/${model}`;
}

/**
 * What the Run row records as its model. OpenRouter ids stay as they are, so an
 * agent run lines up with every other run of that model; any other provider is
 * prefixed, so "big-pickle" can't pass for an OpenRouter id.
 */
export function recordedModel(plan: AgentPlan, model: string): string {
  return (plan.provider ?? "openrouter") === "openrouter" ? model : `${plan.provider}/${model}`;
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
