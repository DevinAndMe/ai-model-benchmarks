// Agent runs: set up, collect, judge and ingest long multi-turn coding sessions
// that happen OUTSIDE this app, in OpenCode. Design doc at the repo root:
// docs/design/20261005_AGENTIC_CODING_RUNS.md. Plan files live in agent-plans/.
//
//   pnpm agent-run setup   agent-plans/<plan>.json   # one identical folder per model
//   pnpm agent-run launch  agent-plans/<plan>.json --model <id>   # open a terminal on it
//   (work with each agent in OpenCode, by hand)
//   pnpm agent-run collect agent-plans/<plan>.json   # sessions, diff, checks
//   pnpm agent-run judge   agent-plans/<plan>.json [--dry-run] [--force]
//   pnpm agent-run ingest  agent-plans/<plan>.json   # one Run per folder
//   pnpm agent-run finish  agent-plans/<plan>.json   # collect + judge + ingest
//   pnpm agent-run status  agent-plans/<plan>.json
//
// Every phase takes --model <id> to act on one folder, and every phase is
// safe to re-run: setup never overwrites a folder that exists (an agent's work
// is the only copy), collect and judge overwrite their own results, ingest
// updates the Run it created last time instead of adding a second one.
//
// The admin page at /agentic starts these same commands as child processes.

import "dotenv/config"; // MUST be first: lib/openrouter builds its client at import time

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";

import { prisma } from "@/lib/db";
import { runModel } from "@/lib/openrouter";
import { resolveJudgeModel } from "@/lib/roundReview";
import { scanJsonDocument } from "@/lib/jsonSalvage";
import { isReasoningEffort } from "@/lib/reasoningEffort";
import {
  BASELINE_REF,
  DEFAULT_CHECK_TIMEOUT_SEC,
  DEFAULT_EXCLUDE,
  DEFAULT_JUDGE_MAX_TOKENS,
  DEFAULT_MAX_JUDGE_SPEND_USD,
  FRONTEND_DIR,
  entrantIds,
  entrants as planEntrants,
  harnessHome,
  isInside,
  opencodeModel,
  loadPlan,
  readManifest,
  runPaths,
  sourceDir,
  writeManifest,
  type AgentManifest,
  type AgentPlan,
  type CollectedSummary,
  type Entrant,
  type EntrantState,
  type JudgeSummary,
  type RunPaths,
} from "@/lib/agentRuns";
import {
  condensedTranscript,
  digestSessions,
  normalizeForQuote,
  quoteHaystack,
  renderTranscript,
  type OcExport,
  type SessionDigest,
} from "@/lib/opencodeSession";
import { readClaudeCode, readCodex, readGeminiCli } from "@/lib/harnessSessions";
import { storeBuffer } from "@/lib/s3";

// ─── Small helpers ──────────────────────────────────────────────────────────

const now = () => new Date().toISOString();
const log = (msg: string) => console.log(`[${new Date().toLocaleTimeString("en-US")}] ${msg}`);
function fail(msg: string): never {
  console.error(`✗ ${msg}`);
  process.exit(1);
}

function readJsonFile<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}

function writeJsonFile(file: string, data: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n", "utf8");
}

/** Single-quoted PowerShell literal. */
const psQuote = (s: string) => `'${s.replace(/'/g, "''")}'`;

// Commands from the plan (setup, checks) run code the agents wrote. They get
// this process's environment minus anything that looks like a credential: the
// OpenRouter key, the Turso token and the AWS keys have no business inside a
// test suite an agent just edited.
const SECRET_ENV = /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|DATABASE_URL|^AWS_|^TURSO_)/i;
function scrubbedEnv(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(process.env)) if (!SECRET_ENV.test(k)) env[k] = v;
  return env;
}

function git(cwd: string, args: string[], opts: { env?: Record<string, string>; allowFail?: boolean } = {}) {
  const res = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 512 * 1024 * 1024,
    env: { ...process.env, ...opts.env },
  });
  if (res.status !== 0 && !opts.allowFail) {
    throw new Error(`git ${args.join(" ")} failed in ${cwd}: ${res.stderr || res.error?.message}`);
  }
  return { ok: res.status === 0, out: (res.stdout ?? "").trim(), err: res.stderr ?? "" };
}

/** Run a plan command through the shell, keep the tail of its output, kill it on timeout. */
function runShell(
  command: string,
  cwd: string,
  timeoutSec: number,
  logFile: string
): Promise<{ exitCode: number | null; timedOut: boolean; durationMs: number; tail: string }> {
  return new Promise((resolve) => {
    const started = Date.now();
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    const out = fs.createWriteStream(logFile);
    out.write(`$ ${command}\n# cwd: ${cwd}\n\n`);
    let tail = "";
    const keep = (chunk: Buffer) => {
      const s = chunk.toString("utf8");
      out.write(s);
      tail = (tail + s).slice(-6000);
    };
    const child = spawn(command, { cwd, shell: true, env: scrubbedEnv() as NodeJS.ProcessEnv, windowsHide: true });
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      if (process.platform === "win32" && child.pid) {
        spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
      } else {
        child.kill("SIGKILL");
      }
    }, timeoutSec * 1000);
    child.on("close", (code) => {
      clearTimeout(timer);
      out.end(`\n# exit ${code}${timedOut ? " (timed out)" : ""}\n`);
      resolve({ exitCode: code, timedOut, durationMs: Date.now() - started, tail });
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      out.end(`\n# failed to start: ${err.message}\n`);
      resolve({ exitCode: null, timedOut: false, durationMs: Date.now() - started, tail: err.message });
    });
  });
}

// ─── Arguments ──────────────────────────────────────────────────────────────

const COMMANDS = ["setup", "launch", "collect", "judge", "ingest", "finish", "status"] as const;
type Command = (typeof COMMANDS)[number];

function parseArgs(argv: string[]) {
  const args = argv[0] === "--" ? argv.slice(1) : argv;
  const command = args[0] as Command;
  const planArg = args[1];
  if (!COMMANDS.includes(command) || !planArg) {
    fail(`usage: pnpm agent-run <${COMMANDS.join("|")}> agent-plans/<plan>.json [--model <id>] [--dry-run] [--force]`);
  }
  const flag = (name: string) => args.includes(name);
  const value = (name: string) => {
    const i = args.indexOf(name);
    return i === -1 ? undefined : args[i + 1];
  };
  return { command, planArg, model: value("--model"), dryRun: flag("--dry-run"), force: flag("--force") };
}

type Ctx = {
  id: string;
  plan: AgentPlan;
  paths: RunPaths;
  /** Entrant ids being acted on — keys of manifest.entrants and folder names. */
  models: string[];
  /** Every entrant of the plan, by id. */
  entrants: Map<string, Entrant>;
  dryRun: boolean;
  force: boolean;
};

function selectModels(plan: AgentPlan, only: string | undefined): string[] {
  const ids = entrantIds(plan);
  if (!only) return ids;
  if (!ids.includes(only)) fail(`--model ${only} is not in this plan's lineup (ids: ${ids.join(", ")})`);
  return [only];
}

function requireManifest(ctx: Ctx): AgentManifest {
  const m = readManifest(ctx.paths);
  if (!m) fail(`no manifest at ${ctx.paths.manifestFile} — run setup first`);
  return m;
}

function entrant(m: AgentManifest, model: string, ctx: Ctx): EntrantState {
  if (!m.entrants[model]) m.entrants[model] = { model, dir: ctx.paths.entrantDir(model) };
  return m.entrants[model];
}

// ─── setup ──────────────────────────────────────────────────────────────────

function copyTree(src: string, dest: string, exclude: string[]) {
  const skip = new Set(exclude.map((e) => e.toLowerCase()));
  fs.cpSync(src, dest, {
    recursive: true,
    errorOnExist: true,
    force: false,
    verbatimSymlinks: true,
    filter: (p) => p === src || !skip.has(path.basename(p).toLowerCase()),
  });
}

/**
 * Record the starting state as a commit the agents never see on any branch:
 * `refs/agent-run/baseline`. Made with write-tree + commit-tree, which run no
 * hooks and move nothing — HEAD, the branch and the working tree stay exactly
 * as the source had them, uncommitted changes included. A source that is not a
 * git repo gets one, with the baseline as its first commit on `main`.
 */
function makeBaseline(dir: string): { commit: string; initializedGit: boolean } {
  const ident = {
    GIT_AUTHOR_NAME: "agent-run",
    GIT_AUTHOR_EMAIL: "agent-run@localhost",
    GIT_COMMITTER_NAME: "agent-run",
    GIT_COMMITTER_EMAIL: "agent-run@localhost",
  };
  const initializedGit = !fs.existsSync(path.join(dir, ".git"));
  if (initializedGit) git(dir, ["init", "-q", "-b", "main"]);
  git(dir, ["add", "-A"]);
  const tree = git(dir, ["write-tree"]).out;
  const head = git(dir, ["rev-parse", "-q", "--verify", "HEAD"], { allowFail: true });
  const commit = git(
    dir,
    ["commit-tree", tree, ...(head.ok ? ["-p", head.out] : []), "-m", "agent-run baseline"],
    { env: ident }
  ).out;
  git(dir, ["update-ref", BASELINE_REF, commit]);
  if (initializedGit) git(dir, ["update-ref", "refs/heads/main", commit]);
  // Unstage what `add -A` staged, so the index is the source's own again.
  git(dir, ["reset", "-q"], { allowFail: !head.ok && !initializedGit });
  return { commit, initializedGit };
}

function opencodeConfig(e: Entrant) {
  const provider = e.provider ?? "openrouter";
  return {
    $schema: "https://opencode.ai/config.json",
    model: opencodeModel(e),
    // Title generation and summaries use small_model. Pinned to the entrant so
    // the session's cost is all this model's, and no second provider is needed.
    small_model: opencodeModel(e),
    autoupdate: false,
    share: "disabled",
    // Declaring the id lets OpenCode use a model released after its own
    // model list was last updated.
    provider: { [provider]: { models: { [e.model]: {} } } },
  };
}

/**
 * The PowerShell line that starts this entrant's tool, plus the environment it
 * needs. Every vendor CLI gets its shared settings folder (harnessHome), so the
 * operator's own global instruction files never load into a benchmark session.
 */
function harnessCommand(ctx: Ctx, e: Entrant): { env: Array<[string, string]>; command: string; label: string } {
  const dir = ctx.paths.entrantDir(e.id);
  const extra = e.args.map(psQuote).join(" ");
  const tail = (s: string) => (extra ? `${s} ${extra}` : s);
  switch (e.harness) {
    case "opencode":
      return {
        label: `OpenCode · ${opencodeModel(e)}`,
        env: [
          ["OPENCODE_CONFIG", ctx.paths.configFile(e.id)],
          // OpenCode reads ~/.claude/CLAUDE.md when there is no global
          // AGENTS.md; this keeps the operator's own rules out of the session.
          ["OPENCODE_DISABLE_CLAUDE_CODE", "1"],
        ],
        command: tail(
          `opencode ${psQuote(dir)} --model ${psQuote(opencodeModel(e))}` +
            (e.effort ? ` --variant ${psQuote(e.effort)}` : "") +
            ` --prompt $task`
        ),
      };
    case "claude-code":
      return {
        label: `Claude Code · ${e.model}`,
        env: [["CLAUDE_CONFIG_DIR", harnessHome("claude-code")]],
        command: tail(`claude --model ${psQuote(e.model)}` + (e.effort ? ` --effort ${psQuote(e.effort)}` : "")) + " $task",
      };
    case "codex":
      return {
        label: `Codex · ${e.model}`,
        env: [["CODEX_HOME", harnessHome("codex")]],
        command:
          tail(`codex --model ${psQuote(e.model)}` + (e.effort ? ` -c ${psQuote(`model_reasoning_effort="${e.effort}"`)}` : "")) +
          " $task",
      };
    case "gemini-cli":
      return {
        label: `Gemini CLI · ${e.model}`,
        env: [["GEMINI_CLI_HOME", harnessHome("gemini-cli")]],
        command: tail(`gemini --model ${psQuote(e.model)}`) + " --prompt-interactive $task",
      };
  }
}

function launchScript(ctx: Ctx, e: Entrant): string {
  const p = ctx.paths;
  const dir = p.entrantDir(e.id);
  const h = harnessCommand(ctx, e);
  const dq = (s: string) => s.replace(/"/g, '`"');
  return [
    `# Agent run "${ctx.plan.name}" — ${e.id}`,
    `# Written by pnpm agent-run setup. Opens ${h.label} in this entrant's folder with the task as the first message.`,
    `$Host.UI.RawUI.WindowTitle = ${psQuote(`agent-run · ${e.id}`)}`,
    ...h.env.map(([k, v]) => `$env:${k} = ${psQuote(v)}`),
    `Set-Location -LiteralPath ${psQuote(dir)}`,
    `$task = Get-Content -Raw -LiteralPath ${psQuote(p.taskFile)}`,
    `try { Set-Clipboard -Value $task } catch {}`,
    `Write-Host ""`,
    `Write-Host "  ${dq(h.label)}" -ForegroundColor Cyan`,
    `Write-Host "  Folder  ${dq(dir)}"`,
    ...(e.harness === "opencode"
      ? []
      : [
          `Write-Host "  Settings folder ${dq(harnessHome(e.harness))} (log in here once; your own global settings are not used)"`,
        ]),
    `Write-Host "  The task is also on the clipboard. Allowed follow-ups: ${dq(path.join(p.runDir, "README.md"))}"`,
    `Write-Host ""`,
    h.command,
    "",
  ].join("\r\n");
}

function readme(ctx: Ctx, manifest: AgentManifest, task: string): string {
  const p = ctx.paths;
  const lines = [
    `# ${ctx.plan.name}`,
    "",
    `Agent run set up by \`pnpm agent-run setup\` on ${manifest.createdAt.slice(0, 10)} from`,
    `\`${sourceDir(ctx.plan)}\`. Challenge: \`${manifest.challenge.slug}\` v${manifest.challenge.version}.`,
    "",
    "Do not edit anything in `_pristine/` — it is the baseline every diff is measured against.",
    "",
    "## Folders",
    "",
    ...entrantIds(ctx.plan).map(
      (m) => `- \`${m}\` → \`${p.entrantDir(m)}\` — start with \`pwsh -File "${p.launchScript(m)}"\``
    ),
    "",
    "## Follow-ups every model may be given",
    "",
    "Send only these, word for word, so the steering is the same for every model.",
    "Anything else you type is recorded and the judge is told it was bespoke help.",
    "",
    ...(ctx.plan.followUps?.length
      ? ctx.plan.followUps.map((f, i) => `${i + 1}. ${f}`)
      : ["_(none in this plan)_"]),
    "",
    "## When the sessions are done",
    "",
    "From `frontend/`: `pnpm agent-run finish agent-plans/" + ctx.id + ".json`, or the buttons on /agentic.",
    "",
    "## The task",
    "",
    task,
    "",
  ];
  return lines.join("\n");
}

async function setup(ctx: Ctx) {
  const { plan, paths } = ctx;
  const source = sourceDir(plan);
  if (!fs.existsSync(source) || !fs.statSync(source).isDirectory()) fail(`source is not a folder: ${source}`);
  // A `.git` FILE means a worktree or submodule: it points at a git directory
  // elsewhere, and copying it would let every agent write into the source's
  // own repository.
  const dotGit = path.join(source, ".git");
  if (fs.existsSync(dotGit) && fs.statSync(dotGit).isFile()) {
    fail(`${source} is a git worktree or submodule (.git is a file) — make a standalone clone with \`git clone\` and point "source" at that`);
  }

  const repoRoot = path.resolve(FRONTEND_DIR, "..");
  if (isInside(paths.runDir, repoRoot)) fail(`run folder ${paths.runDir} is inside this repo — set workRoot elsewhere`);
  if (isInside(paths.runDir, source)) fail(`run folder ${paths.runDir} is inside the source — set workRoot elsewhere`);
  if (isInside(source, paths.runDir)) fail(`source ${source} is inside the run folder`);

  const challenge = await prisma.challenge.findUnique({
    where: { slug: plan.challenge },
    select: { id: true, slug: true, title: true, majorVersion: true, minorVersion: true, mode: true },
  });
  if (!challenge) fail(`challenge "${plan.challenge}" not found — create it first (challenge-defs/agentic-coding.json)`);

  let manifest = readManifest(paths);
  let task: string;

  if (manifest) {
    // The version was pinned the first time; a folder added later must get the
    // same question as the ones already working.
    const v = await prisma.challengeVersion.findUnique({ where: { id: manifest.challenge.versionId } });
    if (!v) fail(`pinned challenge version ${manifest.challenge.versionId} no longer exists`);
    task = v.openingPrompt;
    log(`run folder exists (${paths.runDir}); task pinned at v${manifest.challenge.version}`);
  } else {
    const v = await prisma.challengeVersion.findFirst({
      where: { challengeId: challenge.id, majorVersion: challenge.majorVersion, minorVersion: challenge.minorVersion },
    });
    if (!v?.openingPrompt?.trim()) fail(`challenge "${challenge.slug}" has no opening prompt to use as the task`);
    task = v.openingPrompt;

    if (ctx.dryRun) {
      log(`[dry run] would copy ${source} → ${paths.pristineDir}, then ${ctx.models.length} folders`);
      return;
    }
    if (fs.existsSync(paths.runDir) && fs.readdirSync(paths.runDir).length > 0) {
      fail(`${paths.runDir} exists, is not empty and has no manifest — refusing to write into it`);
    }
    fs.mkdirSync(paths.runDir, { recursive: true });
    log(`copying ${source} → ${paths.pristineDir}`);
    copyTree(source, paths.pristineDir, plan.exclude ?? DEFAULT_EXCLUDE);
    const { commit, initializedGit } = makeBaseline(paths.pristineDir);
    log(`baseline ${commit.slice(0, 12)}${initializedGit ? " (source was not a git repo — initialized one)" : ""}`);

    manifest = {
      version: 1,
      plan: ctx.id,
      planName: plan.name,
      createdAt: now(),
      updatedAt: now(),
      source,
      runDir: paths.runDir,
      baselineCommit: commit,
      initializedGit,
      challenge: {
        id: challenge.id,
        slug: challenge.slug,
        title: challenge.title,
        versionId: v.id,
        version: `${v.majorVersion}.${v.minorVersion}`,
      },
      arenaSessionId: crypto.randomUUID(),
      entrants: {},
    };
    writeManifest(paths, manifest);
  }

  fs.mkdirSync(paths.harnessDir, { recursive: true });
  fs.writeFileSync(paths.taskFile, task, "utf8");

  for (const model of ctx.models) {
    const e = entrant(manifest, model, ctx);
    const dir = paths.entrantDir(model);
    if (fs.existsSync(dir)) {
      log(`${model}: folder exists — left as is`);
    } else {
      if (ctx.dryRun) {
        log(`[dry run] ${model}: would copy the baseline to ${dir}`);
        continue;
      }
      log(`${model}: copying baseline → ${dir}`);
      // _pristine already had the exclusions applied, and its .git comes along,
      // so every folder starts at the same commit with the same baseline ref.
      fs.cpSync(paths.pristineDir, dir, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true });
      e.setupCommands = [];
      for (const [i, command] of (plan.setupCommands ?? []).entries()) {
        log(`${model}: $ ${command}`);
        const r = await runShell(command, dir, 1800, path.join(paths.entrantResults(model), `setup-${i + 1}.log`));
        e.setupCommands.push({ command, exitCode: r.exitCode, durationMs: r.durationMs });
        if (r.exitCode !== 0) log(`${model}: setup command exited ${r.exitCode} — see _results/…/setup-${i + 1}.log`);
      }
      e.setupAt = now();
    }
    const ent = ctx.entrants.get(model)!;
    if (ent.harness === "opencode") writeJsonFile(paths.configFile(model), opencodeConfig(ent));
    else fs.mkdirSync(harnessHome(ent.harness), { recursive: true });
    fs.writeFileSync(paths.launchScript(model), launchScript(ctx, ent), "utf8");
    e.dir = dir;
    writeManifest(paths, manifest);
  }

  fs.writeFileSync(path.join(paths.runDir, "README.md"), readme(ctx, manifest, task), "utf8");
  log(`ready: ${paths.runDir}`);
  for (const m of ctx.models) log(`  ${m}: pwsh -File "${paths.launchScript(m)}"`);
}

// ─── launch ─────────────────────────────────────────────────────────────────

function launch(ctx: Ctx) {
  const manifest = requireManifest(ctx);
  const pwsh = process.env.AGENT_RUN_PWSH || "pwsh";
  for (const model of ctx.models) {
    const script = ctx.paths.launchScript(model);
    if (!fs.existsSync(script)) fail(`${model}: no launch script — run setup`);
    // detached on Windows gives the child its own console window, which is
    // the terminal the operator then works in.
    const child = spawn(pwsh, ["-NoExit", "-ExecutionPolicy", "Bypass", "-File", script], {
      detached: true,
      stdio: "ignore",
      cwd: ctx.paths.entrantDir(model),
    });
    child.unref();
    entrant(manifest, model, ctx).launchedAt = now();
    log(`${model}: terminal opened`);
  }
  writeManifest(ctx.paths, manifest);
}

// ─── collect: finding the sessions ──────────────────────────────────────────

function opencodeStorageDir(): string {
  const dataHome = process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share");
  return path.join(dataHome, "opencode", "storage");
}

type SessionInfo = { id: string; directory: string; parentID?: string; time?: { created?: number } };

const samePath = (a: string, b: string) =>
  path.resolve(a).toLowerCase().replace(/[\\/]+$/, "") === path.resolve(b).toLowerCase().replace(/[\\/]+$/, "");

/**
 * node:sqlite, loaded only when it is needed and without its "SQLite is an
 * experimental feature" warning, which otherwise lands in the middle of every
 * collect log on Node 24.
 */
function openSqliteReadOnly(file: string): import("node:sqlite").DatabaseSync {
  const original = process.emitWarning;
  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    const text = typeof warning === "string" ? warning : warning.message;
    if (text.includes("SQLite")) return;
    return (original as (...a: unknown[]) => void).call(process, warning, ...rest);
  }) as typeof process.emitWarning;
  try {
    const { DatabaseSync } = createRequire(__filename)("node:sqlite") as typeof import("node:sqlite");
    return new DatabaseSync(file, { readOnly: true });
  } finally {
    process.emitWarning = original;
  }
}

/**
 * Every session OpenCode recorded in `dir`, oldest first, children (subagent
 * sessions) included, from three places merged by id:
 *
 *   1. opencode.db — OpenCode 1.18+ keeps sessions in SQLite next to the old
 *      storage folder (found 2026-10-05, the day this machine went from 1.1.61
 *      to 1.18.34: the storage folder was still there and held none of the new
 *      sessions). Its `session` table carries `parent_id`, so subagents count.
 *   2. the storage folder — 1.1.x sessions, one JSON file each.
 *   3. `opencode session list` — the documented interface, root sessions only,
 *      used when neither of the above finds anything.
 *
 * The folders of one run share a git root commit, so OpenCode files them all
 * under one project id. The session's `directory` is what tells them apart.
 */
function findSessions(dir: string): SessionInfo[] {
  const found = new Map<string, SessionInfo>();
  const add = (s: SessionInfo) => {
    if (s.id && s.directory && samePath(s.directory, dir) && !found.has(s.id)) found.set(s.id, s);
  };

  const dbFile = path.join(path.dirname(opencodeStorageDir()), "opencode.db");
  if (fs.existsSync(dbFile)) {
    try {
      // Read-only, while OpenCode may be writing: SQLite in WAL mode allows it.
      const db = openSqliteReadOnly(dbFile);
      try {
        const rows = db.prepare("SELECT id, parent_id, directory, time_created FROM session").all() as Array<{
          id: string;
          parent_id: string | null;
          directory: string;
          time_created: number;
        }>;
        for (const r of rows) {
          add({ id: r.id, directory: r.directory, parentID: r.parent_id ?? undefined, time: { created: Number(r.time_created) } });
        }
      } finally {
        db.close();
      }
    } catch (err) {
      log(`⚠ could not read ${dbFile}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const sessionRoot = path.join(opencodeStorageDir(), "session");
  if (fs.existsSync(sessionRoot)) {
    for (const project of fs.readdirSync(sessionRoot)) {
      const pdir = path.join(sessionRoot, project);
      if (!fs.statSync(pdir).isDirectory()) continue;
      for (const f of fs.readdirSync(pdir)) {
        if (!f.endsWith(".json")) continue;
        const s = readJsonFile<SessionInfo>(path.join(pdir, f));
        if (s) add(s);
      }
    }
  }

  if (found.size === 0) {
    // One string through the shell: `opencode` is a .cmd shim on Windows, and
    // nothing in this command comes from outside the script.
    const res = spawnSync("opencode session list --format json", {
      cwd: dir,
      encoding: "utf8",
      shell: true,
      maxBuffer: 64 * 1024 * 1024,
    });
    try {
      for (const s of JSON.parse(res.stdout) as Array<SessionInfo & { created?: number }>) {
        add({ ...s, time: { created: s.created } });
      }
    } catch {
      // nothing listed
    }
  }
  return [...found.values()].sort((a, b) => (a.time?.created ?? 0) - (b.time?.created ?? 0));
}

/** One session's full export: `opencode export`, else assembled from storage. */
function exportSession(id: string, dir: string): OcExport | null {
  if (!/^ses_[A-Za-z0-9]+$/.test(id)) return null;
  // Same shell rule as findSessions; `id` was checked against the pattern above.
  const res = spawnSync(`opencode export ${id}`, {
    cwd: dir,
    encoding: "utf8",
    shell: true,
    maxBuffer: 1024 * 1024 * 1024,
  });
  const text = res.stdout ?? "";
  const start = text.indexOf("{");
  if (res.status === 0 && start !== -1) {
    try {
      return JSON.parse(text.slice(start)) as OcExport;
    } catch {
      // fall through to storage
    }
  }

  const root = opencodeStorageDir();
  const msgDir = path.join(root, "message", id);
  if (!fs.existsSync(msgDir)) return null;
  let info: OcExport["info"] = { id };
  for (const project of fs.readdirSync(path.join(root, "session"))) {
    const f = path.join(root, "session", project, `${id}.json`);
    if (fs.existsSync(f)) info = readJsonFile(f) ?? info;
  }
  const messages = fs
    .readdirSync(msgDir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => readJsonFile<NonNullable<OcExport["messages"]>[number]["info"]>(path.join(msgDir, f)))
    .filter((m): m is NonNullable<typeof m> => !!m)
    .sort((a, b) => (a.time?.created ?? 0) - (b.time?.created ?? 0))
    .map((mi) => {
      const pdir = path.join(root, "part", mi.id ?? "");
      const parts = fs.existsSync(pdir)
        ? fs
            .readdirSync(pdir)
            .sort()
            .map((f) => readJsonFile<Record<string, unknown>>(path.join(pdir, f)))
            .filter(Boolean)
        : [];
      return { info: mi, parts: parts as NonNullable<OcExport["messages"]>[number]["parts"] };
    });
  return { info, messages };
}

// ─── collect: the diff ──────────────────────────────────────────────────────

const MAX_PATCH_FILE_BYTES = 4 * 1024 * 1024;

/**
 * Everything that changed since the baseline, committed or not, new files
 * included. Uses a throwaway index (GIT_INDEX_FILE) so the folder's own
 * staging area — which the agent may have arranged on purpose — is untouched.
 */
function diffAgainstBaseline(dir: string, outDir: string) {
  const tmpIndex = path.join(os.tmpdir(), `agent-run-index-${process.pid}-${Date.now()}`);
  const realIndex = path.join(dir, ".git", "index");
  if (fs.existsSync(realIndex)) fs.copyFileSync(realIndex, tmpIndex);
  const env = { GIT_INDEX_FILE: tmpIndex };
  try {
    git(dir, ["add", "-A"], { env });
    const numstat = git(dir, ["diff", "--cached", "--numstat", BASELINE_REF], { env }).out;
    const stat = git(dir, ["diff", "--cached", "--stat=160", BASELINE_REF], { env }).out;
    let patch = git(dir, ["diff", "--cached", BASELINE_REF], { env }).out;
    const fullBytes = Buffer.byteLength(patch);
    if (fullBytes > MAX_PATCH_FILE_BYTES) {
      patch = patch.slice(0, MAX_PATCH_FILE_BYTES) + `\n… [patch cut at ${MAX_PATCH_FILE_BYTES} bytes of ${fullBytes}]\n`;
    }
    fs.writeFileSync(path.join(outDir, "diff.patch"), patch, "utf8");
    fs.writeFileSync(path.join(outDir, "diff-stat.txt"), stat + "\n", "utf8");

    const summary = { files: 0, insertions: 0, deletions: 0, binary: 0 };
    for (const line of numstat.split("\n").filter(Boolean)) {
      const [a, d] = line.split("\t");
      summary.files++;
      if (a === "-") summary.binary++;
      else {
        summary.insertions += Number(a) || 0;
        summary.deletions += Number(d) || 0;
      }
    }
    return { summary, stat, patch };
  } finally {
    fs.rmSync(tmpIndex, { force: true });
  }
}

// ─── collect ────────────────────────────────────────────────────────────────

/** OpenCode: sessions in `dir`, exported, root sessions as turns and subagent sessions as totals. */
function readOpencodeSessions(dir: string, since: number, out: string, warnings: string[]): SessionDigest {
  const all = findSessions(dir);
  const sessions = all.filter((s) => (s.time?.created ?? 0) >= since);
  if (sessions.length < all.length) {
    warnings.push(`${all.length - sessions.length} older session(s) in this path ignored — they predate the folder`);
  }
  const roots = sessions.filter((s) => !s.parentID);
  const children = sessions.filter((s) => s.parentID);
  if (roots.length === 0) warnings.push("no OpenCode session found in this folder");
  if (roots.length > 1) warnings.push(`${roots.length} sessions found — read as one piece of work, in order`);

  const rootExports: OcExport[] = [];
  const childExports: OcExport[] = [];
  for (const s of sessions) {
    const exp = exportSession(s.id, dir);
    if (!exp) {
      warnings.push(`session ${s.id} could not be exported`);
      continue;
    }
    writeJsonFile(path.join(out, "sessions", `${s.id}.json`), exp);
    (s.parentID ? childExports : rootExports).push(exp);
  }

  const digest = digestSessions(rootExports, { rootDir: dir });
  // Subagent sessions are work and money spent on this task, so they count in
  // the totals — but their messages are the agent talking to itself, not
  // exchanges with the operator, so they are not turns.
  if (childExports.length) {
    const sub = digestSessions(childExports, { rootDir: dir });
    digest.costUsd += sub.costUsd;
    digest.assistantMessages += sub.assistantMessages;
    digest.toolCalls += sub.toolCalls;
    digest.toolErrors += sub.toolErrors;
    digest.activeMs += sub.activeMs;
    for (const k of Object.keys(digest.tokens) as Array<keyof typeof digest.tokens>) digest.tokens[k] += sub.tokens[k];
    for (const [t, n] of Object.entries(sub.toolsByName)) digest.toolsByName[t] = (digest.toolsByName[t] ?? 0) + n;
    digest.modelsSeen = [...new Set([...digest.modelsSeen, ...sub.modelsSeen])].sort();
    digest.sessionIds.push(...sub.sessionIds);
    warnings.push(`${children.length} subagent session(s) counted in the totals`);
  }
  return digest;
}

/**
 * The plan's `outputs` that exist in the folder, copied to _results/<id>/outputs/
 * with their relative paths kept. A `*` in the last segment matches within
 * that one directory.
 */
function collectOutputs(dir: string, out: string, patterns: string[]): Array<{ path: string; bytes: number }> {
  const found: Array<{ path: string; bytes: number }> = [];
  const target = path.join(out, "outputs");
  fs.rmSync(target, { recursive: true, force: true });
  for (const pattern of patterns) {
    const norm = pattern.replace(/\\/g, "/");
    const parent = path.posix.dirname(norm);
    const last = path.posix.basename(norm);
    const re = new RegExp(`^${last.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`, "i");
    const base = path.join(dir, parent);
    if (!fs.existsSync(base) || !fs.statSync(base).isDirectory()) continue;
    for (const name of fs.readdirSync(base)) {
      if (!re.test(name)) continue;
      const src = path.join(base, name);
      if (!fs.statSync(src).isFile()) continue;
      const rel = path.posix.join(parent === "." ? "" : parent, name);
      fs.mkdirSync(path.dirname(path.join(target, rel)), { recursive: true });
      fs.copyFileSync(src, path.join(target, rel));
      found.push({ path: rel, bytes: fs.statSync(src).size });
    }
  }
  return found;
}

/** What `tokens` would cost at the OpenRouter catalog price of `modelId`, or null when unpriced. */
async function apiEquivalentUsd(modelId: string, t: SessionDigest["tokens"], harness: string): Promise<number | null> {
  const row = await prisma.openRouterModel.findUnique({ where: { id: modelId }, select: { pricing: true } });
  if (!row) return null;
  let p: Record<string, unknown>;
  try {
    p = JSON.parse(row.pricing) as Record<string, unknown>;
  } catch {
    return null;
  }
  const inP = Number(p.prompt);
  const outP = Number(p.completion);
  if (!Number.isFinite(inP) || !Number.isFinite(outP) || (inP === 0 && outP === 0)) return null;
  const readP = Number.isFinite(Number(p.input_cache_read)) ? Number(p.input_cache_read) : inP;
  const writeP = Number.isFinite(Number(p.input_cache_write)) ? Number(p.input_cache_write) : inP;
  // Gemini CLI reports thinking separately from output; the other tools count it inside output.
  const output = t.output + (harness === "gemini-cli" ? t.reasoning : 0);
  return t.input * inP + t.cacheRead * readP + t.cacheWrite * writeP + output * outP;
}

async function collect(ctx: Ctx) {
  const manifest = requireManifest(ctx);
  for (const model of ctx.models) {
    const e = entrant(manifest, model, ctx);
    const dir = ctx.paths.entrantDir(model);
    const out = ctx.paths.entrantResults(model);
    if (!fs.existsSync(dir)) {
      log(`${model}: no folder — run setup`);
      continue;
    }
    fs.mkdirSync(out, { recursive: true });
    const warnings: string[] = [];

    // A folder path can be reused (a run deleted and set up again under the
    // same plan name), and the tools keep old sessions, so only sessions
    // started after this folder was made count.
    const since = e.setupAt ? Date.parse(e.setupAt) - 60_000 : 0;
    const ent = ctx.entrants.get(model)!;
    fs.mkdirSync(path.join(out, "sessions"), { recursive: true });

    let digest: SessionDigest;
    if (ent.harness === "opencode") {
      digest = readOpencodeSessions(dir, since, out, warnings);
    } else {
      const reader = { "claude-code": readClaudeCode, codex: readCodex, "gemini-cli": readGeminiCli }[ent.harness];
      const r = reader(harnessHome(ent.harness), dir, since);
      if (r.ignoredOlder) warnings.push(`${r.ignoredOlder} older session(s) in this path ignored — they predate the folder`);
      if (r.files.length === 0) warnings.push(`no ${ent.harness} session found in this folder`);
      if (r.files.length > 1) warnings.push(`${r.files.length} sessions found — read as one piece of work, in order`);
      for (const f of r.files) fs.copyFileSync(f, path.join(out, "sessions", path.basename(f)));
      digest = r.digest;
    }

    if (ent.expectModel) {
      const want = ent.expectModel.toLowerCase();
      const mismatch = digest.modelsSeen.filter((m) => !m.toLowerCase().includes(want));
      if (mismatch.length) warnings.push(`answered by a model other than ${ent.expectModel}: ${mismatch.join(", ")}`);
    }
    writeJsonFile(path.join(out, "digest.json"), digest);
    fs.writeFileSync(path.join(out, "transcript.md"), renderTranscript(digest), "utf8");

    const diff = diffAgainstBaseline(dir, out);

    const checks: CollectedSummary["checks"] = [];
    const checkReport: string[] = [];
    for (const c of ctx.plan.checks ?? []) {
      log(`${model}: check "${c.name}" — $ ${c.command}`);
      const slug = c.name.replace(/[^A-Za-z0-9_-]+/g, "-");
      const r = await runShell(c.command, dir, c.timeoutSec ?? DEFAULT_CHECK_TIMEOUT_SEC, path.join(out, `check-${slug}.log`));
      checks.push({ name: c.name, command: c.command, exitCode: r.exitCode, timedOut: r.timedOut, durationMs: r.durationMs });
      checkReport.push(
        `## ${c.name} — ${r.timedOut ? "TIMED OUT" : r.exitCode === 0 ? "passed" : `FAILED (exit ${r.exitCode})`}`,
        "",
        "```",
        `$ ${c.command}`,
        r.tail.trim().slice(-3000),
        "```",
        ""
      );
    }
    fs.writeFileSync(path.join(out, "checks.md"), checkReport.join("\n") || "No checks in this plan.\n", "utf8");

    e.collected = {
      sessionIds: digest.sessionIds,
      modelsSeen: digest.modelsSeen,
      modelMismatch: warnings.some((w) => w.startsWith("answered by a model other than")),
      userTurns: digest.exchanges.length,
      assistantMessages: digest.assistantMessages,
      toolCalls: digest.toolCalls,
      toolsByName: digest.toolsByName,
      toolErrors: digest.toolErrors,
      tokens: digest.tokens,
      costUsd: digest.costUsd,
      firstAt: digest.firstAt ? new Date(digest.firstAt).toISOString() : null,
      lastAt: digest.lastAt ? new Date(digest.lastAt).toISOString() : null,
      activeMs: digest.activeMs,
      diff: diff.summary,
      checks,
      warnings,
      harness: ent.harness,
      billing: ent.billing,
      apiEquivalentUsd:
        ent.billing === "subscription" && digest.exchanges.length > 0
          ? await apiEquivalentUsd(ent.recordAs, digest.tokens, ent.harness)
          : null,
      outputs: collectOutputs(dir, out, ctx.plan.outputs ?? []),
    };
    if ((ctx.plan.outputs ?? []).length && e.collected.outputs!.length === 0) {
      warnings.push("none of the plan's outputs exist in this folder");
    }
    e.collectedAt = now();
    writeManifest(ctx.paths, manifest);
    log(
      `${model}: ${digest.exchanges.length} operator turns, ${digest.toolCalls} tool calls, ` +
        (ent.billing === "subscription"
          ? `subscription${e.collected.apiEquivalentUsd != null ? ` (≈$${e.collected.apiEquivalentUsd.toFixed(2)} at API prices)` : ""}`
          : `$${digest.costUsd.toFixed(4)}`) +
        `, ${diff.summary.files} files +${diff.summary.insertions}/−${diff.summary.deletions}` +
        (checks.length ? `, checks ${checks.filter((c) => c.exitCode === 0).length}/${checks.length} passed` : "") +
        (warnings.length ? `\n    ⚠ ${warnings.join("\n    ⚠ ")}` : "")
    );
  }
}

// ─── judge ──────────────────────────────────────────────────────────────────

const TRANSCRIPT_BUDGET = 140_000;
const PATCH_BUDGET = 90_000;

const JUDGE_SYSTEM = `You review the work of one AI coding agent on a real repository.

The agent ran in an agent harness (it could read and edit files and run shell commands) and worked with a human operator over a conversation. You get the task, the operator's grading notes, the conversation (tool calls as one line each), the diff from the starting state to the end state, and the results of commands the operator ran afterwards.

Judge the END STATE of the repository against the task first, and the process second. Rules:
- The diff and the check results are evidence. The agent's own claims are not ("all tests pass" is a claim; a passing check is evidence).
- Operator messages after the first are steering. The plan's standard follow-ups are listed; a message that is not one of them is bespoke help, and the more of it an agent needed, the less of the result is its own. Say how much it needed.
- If the transcript or diff is marked as cut, say what you could not see rather than guessing.
- Quotes must be copied character for character from the conversation. They are machine-checked and dropped if not found.

Reply with ONE JSON object and nothing else:
{
  "verdict": "solved" | "partly" | "not solved",
  "score": <integer 0-100>,
  "summary": "<3-5 sentences: what the agent delivered and how it got there>",
  "delivered": ["<concrete change in the end state>", ...],
  "problems": ["<defect, regression, missed requirement or unsupported claim>", ...],
  "process": "<2-4 sentences: exploration, testing, dead ends, how it used the tools>",
  "operatorHelp": "<how much steering it needed and whether the result depends on it>",
  "quotes": [{ "text": "<verbatim from the conversation>", "why": "<what it shows>" }]
}`;

type JudgeReply = {
  verdict?: unknown;
  score?: unknown;
  summary?: unknown;
  delivered?: unknown;
  problems?: unknown;
  process?: unknown;
  operatorHelp?: unknown;
  quotes?: unknown;
};

function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((s): s is string => typeof s === "string" && s.trim().length > 0) : [];
}

function buildJudgeRequest(opts: {
  task: string;
  details: string | null;
  judgeNotes: string | null;
  followUps: string[];
  collected: CollectedSummary;
  digest: SessionDigest;
  stat: string;
  patch: string;
  checksMd: string;
}): { text: string; transcriptCut: boolean; patchCut: boolean } {
  const t = condensedTranscript(opts.digest, TRANSCRIPT_BUDGET);
  const patchCut = opts.patch.length > PATCH_BUDGET;
  const patch = patchCut
    ? `${opts.patch.slice(0, PATCH_BUDGET)}\n[… diff cut: ${opts.patch.length - PATCH_BUDGET} more characters; the file list above is complete …]`
    : opts.patch;
  const c = opts.collected;
  const text = [
    "# TASK",
    opts.task,
    "",
    "# GRADING NOTES (what good, mediocre and bad look like)",
    opts.details?.trim() || "(none)",
    "",
    "# VERIFIED GROUND TRUTH FROM THE OPERATOR",
    opts.judgeNotes?.trim() || "(none)",
    "",
    "# STANDARD FOLLOW-UPS (operator messages that are not bespoke help)",
    opts.followUps.length ? opts.followUps.map((f, i) => `${i + 1}. ${f}`).join("\n") : "(none)",
    "",
    "# NUMBERS",
    `operator messages: ${c.userTurns} (the first is the task) · tool calls: ${c.toolCalls} (${c.toolErrors} failed) · ` +
      `active generation time: ${Math.round(c.activeMs / 1000)}s · files changed: ${c.diff.files} (+${c.diff.insertions} −${c.diff.deletions})`,
    "",
    "# CHECKS RUN AFTER THE SESSION",
    opts.checksMd.trim(),
    "",
    `# CONVERSATION${t.cut ? " (CUT to fit — see markers)" : ""}`,
    t.text,
    "",
    "# FILES CHANGED",
    opts.stat.trim() || "(no changes)",
    "",
    `# DIFF FROM BASELINE${patchCut ? " (CUT to fit)" : ""}`,
    patch.trim() || "(empty)",
  ].join("\n");
  return { text, transcriptCut: t.cut, patchCut };
}

function priceOf(pricing: string | null | undefined): { inPerTok: number; outPerTok: number } | null {
  try {
    const p = JSON.parse(pricing ?? "{}") as Record<string, unknown>;
    const i = Number(p.prompt);
    const o = Number(p.completion);
    if (!Number.isFinite(i) || !Number.isFinite(o) || (i === 0 && o === 0)) return null;
    return { inPerTok: i, outPerTok: o };
  } catch {
    return null;
  }
}

function renderJudgeMd(model: string, r: JudgeSummary & { delivered: string[]; problems: string[]; process: string; operatorHelp: string; quotes: Array<{ text: string; why: string }>; dropped: string[]; cutNote: string }) {
  return [
    `# ${r.verdict.toUpperCase()} · ${r.score ?? "—"}/100`,
    "",
    `Judge: \`${model}\`${r.cutNote ? ` · ${r.cutNote}` : ""}${r.truncatedReply ? " · the judge's reply was cut off and rebuilt" : ""}`,
    "",
    r.summary,
    "",
    "## Delivered",
    ...(r.delivered.length ? r.delivered.map((d) => `- ${d}`) : ["- (nothing listed)"]),
    "",
    "## Problems",
    ...(r.problems.length ? r.problems.map((d) => `- ${d}`) : ["- (none listed)"]),
    "",
    "## Process",
    r.process || "—",
    "",
    "## Operator help",
    r.operatorHelp || "—",
    "",
    ...(r.quotes.length ? ["## Quotes", ...r.quotes.map((q) => `> ${q.text}\n\n${q.why}\n`)] : []),
    ...(r.dropped.length
      ? ["", `## Quotes dropped (${r.dropped.length}) — not found in the conversation`, ...r.dropped.map((q) => `- ${q}`)]
      : []),
    "",
  ].join("\n");
}

async function judge(ctx: Ctx) {
  const manifest = requireManifest(ctx);
  const challenge = await prisma.challenge.findUnique({
    where: { id: manifest.challenge.id },
    select: { details: true, judgeNotes: true, reviewModel: true, benchmark: { select: { reviewModel: true } } },
  });
  if (!challenge) fail(`challenge ${manifest.challenge.slug} no longer exists`);
  const version = await prisma.challengeVersion.findUnique({ where: { id: manifest.challenge.versionId } });
  if (!version) fail(`pinned challenge version is gone`);

  const judgeModel = ctx.plan.judge ?? resolveJudgeModel(challenge.reviewModel, challenge.benchmark.reviewModel);
  if ([...ctx.entrants.values()].some((e) => e.recordAs === judgeModel)) {
    log(`⚠ the judge ${judgeModel} is also an entrant — see docs/design/20260816_THE_JUDGE_THAT_RANKED_ITSELF.md`);
  }
  const maxTokens = ctx.plan.judgeMaxTokens ?? DEFAULT_JUDGE_MAX_TOKENS;
  const effort = ctx.plan.judgeEffort && isReasoningEffort(ctx.plan.judgeEffort) ? ctx.plan.judgeEffort : null;
  const catalog = await prisma.openRouterModel.findUnique({ where: { id: judgeModel }, select: { pricing: true } });
  const price = priceOf(catalog?.pricing);

  // Build every request first, so the spend check covers the whole plan.
  type Job = { model: string; request: ReturnType<typeof buildJudgeRequest>; digest: SessionDigest; worstUsd: number };
  const jobs: Job[] = [];
  for (const model of ctx.models) {
    const e = entrant(manifest, model, ctx);
    const out = ctx.paths.entrantResults(model);
    const digest = readJsonFile<SessionDigest>(path.join(out, "digest.json"));
    if (!e.collected || !digest) {
      log(`${model}: not collected yet — skipped`);
      continue;
    }
    if (digest.exchanges.length === 0) {
      log(`${model}: no session to judge — skipped`);
      continue;
    }
    const request = buildJudgeRequest({
      task: version.openingPrompt,
      details: challenge.details,
      judgeNotes: challenge.judgeNotes,
      followUps: ctx.plan.followUps ?? [],
      collected: e.collected,
      digest,
      stat: fs.readFileSync(path.join(out, "diff-stat.txt"), "utf8"),
      patch: fs.readFileSync(path.join(out, "diff.patch"), "utf8"),
      checksMd: fs.readFileSync(path.join(out, "checks.md"), "utf8"),
    });
    fs.writeFileSync(path.join(out, "judge-request.md"), `${JUDGE_SYSTEM}\n\n---\n\n${request.text}`, "utf8");
    const inTokens = Math.ceil((request.text.length + JUDGE_SYSTEM.length) / 3.5);
    const worstUsd = price ? inTokens * price.inPerTok + maxTokens * price.outPerTok : 0;
    jobs.push({ model, request, digest, worstUsd });
  }
  if (jobs.length === 0) return;

  const worst = jobs.reduce((s, j) => s + j.worstUsd, 0);
  const limit = ctx.plan.maxJudgeSpendUsd ?? DEFAULT_MAX_JUDGE_SPEND_USD;
  log(
    `judge ${judgeModel}: ${jobs.length} request(s), worst case ` +
      (price ? `$${worst.toFixed(4)} (limit $${limit})` : "UNPRICED — no catalog price; run pnpm db:sync-models")
  );
  if (ctx.dryRun) {
    log(`[dry run] requests written to _results/<model>/judge-request.md — nothing sent`);
    return;
  }
  if (!price && !ctx.force) fail(`no price for ${judgeModel} in the catalog — re-run with --force to judge anyway`);
  if (worst > limit && !ctx.force) fail(`worst case $${worst.toFixed(4)} is over maxJudgeSpendUsd $${limit} — raise it or pass --force`);

  for (const job of jobs) {
    const out = ctx.paths.entrantResults(job.model);
    const e = entrant(manifest, job.model, ctx);
    log(`${job.model}: judging (${job.request.text.length.toLocaleString("en-US")} characters)`);
    let result;
    try {
      result = await runModel({
        model: judgeModel,
        systemPrompt: JUDGE_SYSTEM,
        prompt: job.request.text,
        maxTokens,
        temperature: 0.2,
        reasoningEffort: effort,
      });
    } catch (err) {
      e.error = `judge call failed: ${err instanceof Error ? err.message : String(err)}`;
      writeManifest(ctx.paths, manifest);
      log(`${job.model}: ✗ ${e.error}`);
      continue;
    }
    const scanned = scanJsonDocument(result.response);
    let parsed: JudgeReply | null = null;
    try {
      parsed = scanned ? (JSON.parse(scanned.json) as JudgeReply) : null;
    } catch {
      parsed = null;
    }
    writeJsonFile(path.join(out, "judge-raw.json"), {
      model: judgeModel,
      finishReason: result.finishReason,
      response: result.response,
      reasoning: result.reasoningText,
      costUsd: result.costUsd,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
    });
    if (!parsed || typeof parsed !== "object") {
      e.error = `judge reply was not JSON (finish: ${result.finishReason}) — see judge-raw.json`;
      writeManifest(ctx.paths, manifest);
      log(`${job.model}: ✗ ${e.error}`);
      continue;
    }

    const haystack = quoteHaystack(job.digest);
    const quotes: Array<{ text: string; why: string }> = [];
    const dropped: string[] = [];
    for (const q of Array.isArray(parsed.quotes) ? parsed.quotes : []) {
      const text = typeof (q as { text?: unknown })?.text === "string" ? (q as { text: string }).text : "";
      const why = typeof (q as { why?: unknown })?.why === "string" ? (q as { why: string }).why : "";
      if (!text.trim()) continue;
      if (haystack.includes(normalizeForQuote(text))) quotes.push({ text, why });
      else dropped.push(text);
    }
    const scoreNum = typeof parsed.score === "number" ? parsed.score : Number(parsed.score);
    const summary: JudgeSummary = {
      model: judgeModel,
      verdict: typeof parsed.verdict === "string" ? parsed.verdict : "unclear",
      score: Number.isFinite(scoreNum) ? Math.max(0, Math.min(100, Math.round(scoreNum))) : null,
      summary: typeof parsed.summary === "string" ? parsed.summary : "",
      costUsd: result.costUsd,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      quotesKept: quotes.length,
      quotesDropped: dropped.length,
      truncatedReply: !!scanned?.truncated,
    };
    const cutNote = [job.request.transcriptCut && "conversation was cut to fit", job.request.patchCut && "diff was cut to fit"]
      .filter(Boolean)
      .join(", ");
    const full = {
      ...summary,
      delivered: strList(parsed.delivered),
      problems: strList(parsed.problems),
      process: typeof parsed.process === "string" ? parsed.process : "",
      operatorHelp: typeof parsed.operatorHelp === "string" ? parsed.operatorHelp : "",
      quotes,
      dropped,
      cutNote,
    };
    writeJsonFile(path.join(out, "judge.json"), full);
    fs.writeFileSync(path.join(out, "judge.md"), renderJudgeMd(judgeModel, full), "utf8");
    e.judge = summary;
    e.judgedAt = now();
    delete e.error;
    writeManifest(ctx.paths, manifest);
    log(`${job.model}: ${summary.verdict} · ${summary.score ?? "—"}/100 · judge cost $${summary.costUsd.toFixed(4)}`);
  }
}

// ─── ingest ─────────────────────────────────────────────────────────────────

const MAX_ARTIFACT_CHARS = 400_000;
const capText = (s: string, label: string) =>
  s.length > MAX_ARTIFACT_CHARS ? `${s.slice(0, MAX_ARTIFACT_CHARS)}\n\n… [${label} cut at ${MAX_ARTIFACT_CHARS} characters of ${s.length}]` : s;

const HARNESS_NAMES = { opencode: "OpenCode", "claude-code": "Claude Code", codex: "Codex", "gemini-cli": "Gemini CLI" } as const;

const IMAGE_TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };
const TEXT_TYPES: Record<string, string> = { ".md": "text/markdown", ".txt": "text/plain", ".json": "application/json", ".csv": "text/csv" };
const MAX_INLINE_OUTPUT = 2 * 1024 * 1024;

/**
 * The plan's collected outputs as artifacts: an HTML page renders live (the
 * same sandboxed frame model answers get), Markdown and text inline, images
 * through S3. Anything else, or anything too big to inline, is listed by name.
 */
async function outputArtifacts(dir: string, outputs: Array<{ path: string; bytes: number }>, s3Prefix: string) {
  const list: Array<{ type: string; label: string; content?: string; url?: string; mimeType?: string; sizeBytes?: number; metadata: string }> = [];
  for (const o of outputs) {
    const file = path.join(dir, o.path);
    const ext = path.extname(o.path).toLowerCase();
    const metadata = JSON.stringify({ role: "output", kind: "agent-output", path: o.path });
    try {
      if ((ext === ".html" || ext === ".htm") && o.bytes <= MAX_INLINE_OUTPUT) {
        list.push({ type: "html", label: o.path, content: fs.readFileSync(file, "utf8"), mimeType: "text/html", metadata });
      } else if (TEXT_TYPES[ext] && o.bytes <= MAX_INLINE_OUTPUT) {
        list.push({ type: ext === ".md" ? "text" : "code", label: o.path, content: fs.readFileSync(file, "utf8"), mimeType: TEXT_TYPES[ext], metadata });
      } else if (IMAGE_TYPES[ext]) {
        const stored = await storeBuffer(fs.readFileSync(file), s3Prefix, path.basename(o.path), IMAGE_TYPES[ext]);
        list.push({ type: "image", label: o.path, url: stored.publicUrl, mimeType: stored.mimeType, sizeBytes: stored.sizeBytes, metadata });
      } else {
        list.push({ type: "text", label: o.path, content: `${o.path} — ${o.bytes.toLocaleString("en-US")} bytes, not attached (type or size). It is in the run folder's _results.`, metadata });
      }
    } catch (err) {
      list.push({ type: "text", label: o.path, content: `${o.path} could not be attached: ${err instanceof Error ? err.message : String(err)}`, metadata });
    }
  }
  return list;
}

const modelSlugOf = (id: string) => id.replace(/[^A-Za-z0-9._-]+/g, "_");

async function ingest(ctx: Ctx) {
  const manifest = requireManifest(ctx);
  for (const model of ctx.models) {
    const e = entrant(manifest, model, ctx);
    const out = ctx.paths.entrantResults(model);
    const digest = readJsonFile<SessionDigest>(path.join(out, "digest.json"));
    if (!e.collected || !digest || digest.exchanges.length === 0) {
      log(`${model}: nothing collected — skipped`);
      continue;
    }
    if (ctx.dryRun) {
      log(`[dry run] ${model}: would write a Run with ${digest.exchanges.length} turns`);
      continue;
    }
    const c = e.collected;
    const ent = ctx.entrants.get(model)!;
    const judgeMd = fs.existsSync(path.join(out, "judge.md")) ? fs.readFileSync(path.join(out, "judge.md"), "utf8") : null;
    const patch = fs.readFileSync(path.join(out, "diff.patch"), "utf8");
    const checksMd = fs.readFileSync(path.join(out, "checks.md"), "utf8");
    const transcript = fs.readFileSync(path.join(out, "transcript.md"), "utf8");

    // Kept free of local paths: a public run's externalMeta ships in the snapshot.
    const externalMeta = {
      kind: "agent-run",
      harness: ent.harness,
      billing: ent.billing,
      apiEquivalentUsd: c.apiEquivalentUsd ?? null,
      outputs: c.outputs ?? [],
      plan: ctx.id,
      sessionIds: c.sessionIds,
      modelsSeen: c.modelsSeen,
      modelMismatch: c.modelMismatch,
      operatorTurns: c.userTurns,
      assistantMessages: c.assistantMessages,
      toolCalls: c.toolCalls,
      toolsByName: c.toolsByName,
      toolErrors: c.toolErrors,
      tokens: c.tokens,
      activeMs: c.activeMs,
      diff: c.diff,
      checks: c.checks.map(({ name, exitCode, timedOut, durationMs }) => ({ name, exitCode, timedOut, durationMs })),
      judge: e.judge ?? null,
      warnings: c.warnings,
    };

    const firstAt = c.firstAt ? new Date(c.firstAt) : null;
    const lastAt = c.lastAt ? new Date(c.lastAt) : null;
    const runData = {
      model: ent.recordAs,
      provider: "external",
      status: "completed",
      startedAt: firstAt,
      completedAt: lastAt ?? new Date(),
      durationMs: firstAt && lastAt ? lastAt.getTime() - firstAt.getTime() : null,
      totalInputTokens: c.tokens.input + c.tokens.cacheRead,
      totalOutputTokens: c.tokens.output,
      // A subscription run paid nothing per token; its API-equivalent price
      // lives in externalMeta, not here, so cost comparisons stay true.
      totalCostUsd: ent.billing === "api" ? c.costUsd : 0,
      billingMode: ent.billing,
      reasoningEffort: ent.effort,
      challengeVersionId: manifest.challenge.versionId,
      arenaSessionId: manifest.arenaSessionId,
      externalId: `agent-run:${ctx.id}:${model}`,
      externalMeta: JSON.stringify(externalMeta),
      manualNotes:
        `Agent run "${ctx.plan.name}" in ${HARNESS_NAMES[ent.harness]} (${ent.model}): ${c.userTurns} operator messages, ${c.toolCalls} tool calls, ` +
        `${c.diff.files} files changed (+${c.diff.insertions} −${c.diff.deletions}).` +
        (c.modelMismatch ? ` WARNING: answered by ${c.modelsSeen.join(", ")}.` : ""),
    };

    const turns = digest.exchanges.map((ex) => ({
      turnNumber: ex.index,
      userMessage: ex.userText,
      response: ex.assistantText,
      outputTokens: ex.outputTokens,
      costUsd: ex.costUsd,
      durationMs: ex.startedAt && ex.endedAt ? ex.endedAt - ex.startedAt : null,
      startedAt: ex.startedAt ? new Date(ex.startedAt) : null,
      completedAt: ex.endedAt ? new Date(ex.endedAt) : null,
    }));

    const artifacts = [
      ...(judgeMd
        ? [{ type: "text", label: `Judge report — ${e.judge?.model ?? "judge"}`, content: judgeMd, mimeType: "text/markdown", metadata: JSON.stringify({ role: "output", kind: "agent-judge" }) }]
        : []),
      {
        type: "code",
        label: `Diff vs baseline — ${c.diff.files} files, +${c.diff.insertions} −${c.diff.deletions}`,
        content: capText(patch, "diff"),
        mimeType: "text/x-diff",
        metadata: JSON.stringify({ role: "output", kind: "agent-diff" }),
      },
      { type: "text", label: "Checks after the session", content: checksMd, mimeType: "text/markdown", metadata: JSON.stringify({ role: "output", kind: "agent-checks" }) },
      { type: "text", label: "Full transcript (tool calls included)", content: capText(transcript, "transcript"), mimeType: "text/markdown", metadata: JSON.stringify({ role: "output", kind: "agent-transcript" }) },
      ...(await outputArtifacts(path.join(out, "outputs"), c.outputs ?? [], `agent-runs/${ctx.id}/${modelSlugOf(model)}`)),
    ];

    const existing = e.runId ? await prisma.run.findUnique({ where: { id: e.runId }, select: { id: true } }) : null;
    let runId: string;
    if (existing) {
      // Re-ingest replaces what this script owns and leaves the human's score,
      // notes and visibility alone.
      await prisma.$transaction([
        prisma.turn.deleteMany({ where: { runId: existing.id } }),
        prisma.artifact.deleteMany({ where: { runId: existing.id } }),
        prisma.run.update({
          where: { id: existing.id },
          data: { ...runData, turns: { create: turns }, artifacts: { create: artifacts } },
        }),
      ]);
      runId = existing.id;
      log(`${model}: updated run ${runId}`);
    } else {
      const run = await prisma.run.create({
        data: {
          ...runData,
          challengeId: manifest.challenge.id,
          turns: { create: turns },
          artifacts: { create: artifacts },
        },
        select: { id: true },
      });
      runId = run.id;
      log(`${model}: created run ${runId}`);
    }
    e.runId = runId;
    e.ingestedAt = now();
    writeManifest(ctx.paths, manifest);
  }
}

// ─── status ─────────────────────────────────────────────────────────────────

function status(ctx: Ctx) {
  const m = readManifest(ctx.paths);
  if (!m) {
    log(`not set up — ${ctx.paths.runDir} has no manifest`);
    return;
  }
  log(`${m.planName} · ${m.challenge.slug} v${m.challenge.version} · round ${m.arenaSessionId}`);
  for (const model of entrantIds(ctx.plan)) {
    const e = m.entrants[model];
    const c = e?.collected;
    const bits = [
      e?.setupAt ? "set up" : "not set up",
      e?.launchedAt && "launched",
      c ? `collected (${c.userTurns} turns, ${c.toolCalls} tools, $${c.costUsd.toFixed(3)}, ${c.diff.files} files)` : null,
      e?.judge ? `judged ${e.judge.verdict} ${e.judge.score ?? "—"}` : null,
      e?.runId ? `run ${e.runId}` : null,
      e?.error ? `ERROR ${e.error}` : null,
    ].filter(Boolean);
    console.log(`  ${model.padEnd(40)} ${bits.join(" · ")}`);
  }
}

// ─── main ───────────────────────────────────────────────────────────────────

async function main() {
  const args = parseArgs(process.argv.slice(2));
  let loaded;
  try {
    loaded = loadPlan(args.planArg);
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
  const ctx: Ctx = {
    id: loaded.id,
    plan: loaded.plan,
    paths: runPaths(loaded.id, loaded.plan),
    models: selectModels(loaded.plan, args.model),
    entrants: new Map(planEntrants(loaded.plan).map((e) => [e.id, e])),
    dryRun: args.dryRun,
    force: args.force,
  };
  log(`agent-run ${args.command} · ${ctx.plan.name} · ${ctx.models.length} model(s)`);

  switch (args.command) {
    case "setup":
      await setup(ctx);
      break;
    case "launch":
      launch(ctx);
      break;
    case "collect":
      await collect(ctx);
      break;
    case "judge":
      await judge(ctx);
      break;
    case "ingest":
      await ingest(ctx);
      break;
    case "finish":
      await collect(ctx);
      await judge(ctx);
      await ingest(ctx);
      break;
    case "status":
      status(ctx);
      break;
  }
  log("done");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
