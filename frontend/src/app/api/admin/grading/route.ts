import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/db";
import { adminGate } from "@/lib/adminGuard";
import { badRequest } from "@/lib/apiErrors";

export const dynamic = "force-dynamic";

// What the grade-explanation modal shows next to a run's score: the challenge's
// scoring guide (whose numbered checks the auto-grader's notes refer to) and the
// screenshots `pnpm grade-capture` took of this run's page.
//
// GET /api/admin/grading?runId=…
//
// The capture lives in the gitignored data/grading/<slug>/<model dir>/ on this
// machine only, which is why the route sits under api/admin and is stripped from
// the public deploy. A capture is matched on the runId in its evidence.json, not
// on the model name: a folder can hold an older run of the same model, and its
// screenshots would explain a grade they had nothing to do with.

const GRADING_DIR = path.join(process.cwd(), "data", "grading");

type Shot = { file: string; atMs?: number; spread?: number };
type Scenario = { name: string; fps?: number; motion?: Record<string, number>; shots?: Shot[] };
type Evidence = {
  runId?: string;
  bytes?: number;
  consoleErrors?: unknown[];
  scenarios?: Scenario[];
};

async function findCapture(slug: string, runId: string) {
  const root = path.join(GRADING_DIR, slug);
  let dirs: string[];
  try {
    dirs = (await fs.readdir(root, { withFileTypes: true }))
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  } catch {
    return null;
  }
  for (const dir of dirs) {
    let evidence: Evidence;
    try {
      evidence = JSON.parse(await fs.readFile(path.join(root, dir, "evidence.json"), "utf8"));
    } catch {
      continue;
    }
    if (evidence.runId !== runId) continue;
    const stat = await fs.stat(path.join(root, dir, "evidence.json"));
    return {
      dir,
      capturedAt: stat.mtime.toISOString(),
      bytes: evidence.bytes ?? null,
      consoleErrors: evidence.consoleErrors?.length ?? 0,
      scenarios: (evidence.scenarios ?? []).map((s) => ({
        name: s.name,
        fps: s.fps ?? null,
        motion: s.motion ?? null,
        shots: (s.shots ?? []).map((shot) => ({ file: shot.file, atMs: shot.atMs ?? null })),
      })),
    };
  }
  return null;
}

export async function GET(req: NextRequest) {
  const denied = adminGate();
  if (denied) return denied;

  const runId = req.nextUrl.searchParams.get("runId");
  if (!runId) return badRequest("runId is required");

  const run = await prisma.run.findUnique({
    where: { id: runId },
    select: {
      challengeVersion: { select: { majorVersion: true, minorVersion: true } },
      challenge: { select: { slug: true, details: true } },
    },
  });
  if (!run) return NextResponse.json({ error: "No such run" }, { status: 404 });

  return NextResponse.json({
    challengeSlug: run.challenge.slug,
    // The current guide: versions snapshot the prompt, not the scoring guide.
    scoringGuide: run.challenge.details ?? null,
    version: run.challengeVersion
      ? `${run.challengeVersion.majorVersion}.${run.challengeVersion.minorVersion}`
      : null,
    capture: await findCapture(run.challenge.slug, runId),
  });
}
