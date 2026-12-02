import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { prisma } from "@/lib/db";
import { adminGate } from "@/lib/adminGuard";
import { readJson, badRequest } from "@/lib/apiErrors";
import {
  AGENT_ACTIONS,
  FRONTEND_DIR,
  entrantIds,
  entrants,
  harnessHome,
  JOBS_DIR,
  isPidAlive,
  isPlanId,
  jobFile,
  listPlans,
  loadPlan,
  readJob,
  readManifest,
  runPaths,
  tailFile,
  type AgentJob,
} from "@/lib/agentRuns";

export const dynamic = "force-dynamic";

// Agent runs from the browser: list the plans in agent-plans/, show each one's
// manifest and its latest job, and start `scripts/agent-run.ts` as a child
// process. The script does all the work; this route only starts it and reads
// what it wrote. See docs/design/20261005_AGENTIC_CODING_RUNS.md.
//
// Local only, like everything under /api/admin: the app runs in dev on the
// machine that holds the repos, and the work is file copies, git and OpenCode
// on that machine. The plan is chosen by id from agent-plans/ and every path
// comes from the plan file — nothing here takes a path from the request.

function jobState(job: AgentJob | null) {
  if (!job) return null;
  const running = !job.endedAt && isPidAlive(job.pid);
  return { ...job, running, log: tailFile(job.logFile, 24000) };
}

/** Where each challenge's runs live, for links: challenge slug → benchmark slug. */
async function benchmarkSlugs(challengeSlugs: string[]): Promise<Record<string, string>> {
  if (challengeSlugs.length === 0) return {};
  const rows = await prisma.challenge.findMany({
    where: { slug: { in: challengeSlugs } },
    select: { slug: true, benchmark: { select: { slug: true } } },
  });
  return Object.fromEntries(rows.map((r) => [r.slug, r.benchmark.slug]));
}

export async function GET(req: NextRequest) {
  const denied = adminGate();
  if (denied) return denied;

  const plans = listPlans().map((p) => {
    const paths = p.plan ? runPaths(p.id, p.plan) : null;
    return {
      id: p.id,
      error: p.error ?? null,
      plan: p.plan ?? null,
      runDir: paths?.runDir ?? null,
      entrants: p.plan
        ? entrants(p.plan).map((e) => ({ ...e, home: e.harness === "opencode" ? null : harnessHome(e.harness) }))
        : [],
      launchScripts: p.plan && paths ? Object.fromEntries(entrantIds(p.plan).map((m) => [m, paths.launchScript(m)])) : {},
      manifest: paths ? readManifest(paths) : null,
      task: paths && fs.existsSync(paths.taskFile) ? fs.readFileSync(paths.taskFile, "utf8") : null,
      job: jobState(readJob(p.id)),
    };
  });
  const slugs = await benchmarkSlugs([...new Set(plans.flatMap((p) => (p.plan ? [p.plan.challenge] : [])))]);

  const only = req.nextUrl.searchParams.get("plan");
  const result = only ? plans.filter((p) => p.id === only) : plans;
  return NextResponse.json({ plans: result, benchmarkSlugs: slugs });
}

// POST { plan, action, model?, dryRun?, force? }
//   action: setup | collect | judge | ingest | finish | launch
export async function POST(req: NextRequest) {
  const denied = adminGate();
  if (denied) return denied;

  const body = await readJson(req);
  if (!body) return badRequest("Request body must be a JSON object");
  const { plan: planId, action, model, dryRun, force } = body as Record<string, unknown>;

  if (typeof planId !== "string" || !isPlanId(planId)) return badRequest("plan must be a plan id from agent-plans/");
  const isAction = typeof action === "string" && (AGENT_ACTIONS as readonly string[]).includes(action);
  if (!isAction && action !== "launch") {
    return badRequest(`action must be one of ${[...AGENT_ACTIONS, "launch"].join(", ")}`);
  }

  let loaded;
  try {
    loaded = loadPlan(planId);
  } catch (err) {
    return badRequest(err instanceof Error ? err.message : String(err));
  }
  if (model !== undefined && (typeof model !== "string" || !entrantIds(loaded.plan).includes(model))) {
    return badRequest("model must be one of the plan's entrant ids");
  }

  const previous = readJob(planId);
  if (previous && !previous.endedAt && isPidAlive(previous.pid)) {
    return NextResponse.json(
      { error: `"${previous.action}" is still running for this plan (pid ${previous.pid})` },
      { status: 409 }
    );
  }

  const args = [
    path.join(FRONTEND_DIR, "node_modules", "tsx", "dist", "cli.mjs"),
    path.join("scripts", "agent-run.ts"),
    action as string,
    path.join("agent-plans", `${planId}.json`),
    ...(typeof model === "string" ? ["--model", model] : []),
    ...(dryRun === true ? ["--dry-run"] : []),
    ...(force === true ? ["--force"] : []),
  ];

  fs.mkdirSync(JOBS_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const logFile = path.join(JOBS_DIR, `${planId}.${action}.${stamp}.log`);
  const fd = fs.openSync(logFile, "w");
  const child = spawn(process.execPath, args, {
    cwd: FRONTEND_DIR,
    stdio: ["ignore", fd, fd],
    windowsHide: true,
    env: { ...process.env, FORCE_COLOR: "0" },
  });
  fs.closeSync(fd);

  const job: AgentJob = {
    plan: planId,
    action: action as AgentJob["action"],
    args: args.slice(2),
    pid: child.pid ?? null,
    startedAt: new Date().toISOString(),
    logFile,
  };
  fs.writeFileSync(jobFile(planId), JSON.stringify(job, null, 2), "utf8");

  // The dev server outlives the child, so it can record the ending. A job
  // whose server restarted mid-run has no endedAt; the page falls back to
  // checking whether the pid is still alive.
  child.on("exit", (code) => {
    try {
      fs.writeFileSync(
        jobFile(planId),
        JSON.stringify({ ...job, endedAt: new Date().toISOString(), exitCode: code }, null, 2),
        "utf8"
      );
    } catch {
      // the next GET reports it from the pid instead
    }
  });
  child.on("error", () => {});

  return NextResponse.json({ job: jobState(job) }, { status: 202 });
}
