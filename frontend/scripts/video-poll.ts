// Collect video clips whose run stopped waiting before the clip arrived.
//
//   pnpm video-poll            # check every outstanding job, store what has finished
//   pnpm video-poll --dry-run  # report job states, write nothing
//
// A video run submits a job to OpenRouter and waits for it in the process that
// started it (executeRun → runVideoForRun). The job id is written to the Run
// (externalId `gen-vid-…`) the moment it exists, so when that process dies —
// a closed Arena tab, a killed batch-run, a power cut — or gives up after 20
// minutes, the clip is still OpenRouter's to hand over. This finds those runs
// (a gen-vid- job, no turn yet) and finishes them through the same
// persistFirstTurn every other run uses.
//
// A run still "running" is left alone for 25 minutes after it started, so this
// never races a process that is still waiting on its own job.
import "dotenv/config";
import { prisma } from "@/lib/db";
import { checkVideoJob, type VideoJobState } from "@/lib/openrouter";
import { markRunFailed, persistFirstTurn, recordVideoJobBilling, VIDEO_JOB_PREFIX } from "@/lib/runExecution";

const LIVE_WAIT_MS = 25 * 60 * 1000;

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const cutoff = new Date(Date.now() - LIVE_WAIT_MS);
  const runs = await prisma.run.findMany({
    where: {
      externalId: { startsWith: VIDEO_JOB_PREFIX },
      turns: { none: {} },
      OR: [{ status: "failed" }, { status: "running", startedAt: { lt: cutoff } }],
    },
    select: {
      id: true,
      model: true,
      status: true,
      externalId: true,
      externalMeta: true,
      startedAt: true,
      challenge: { select: { slug: true } },
      challengeVersion: { select: { openingPrompt: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  if (runs.length === 0) {
    console.log("no outstanding video jobs");
    return;
  }

  let collected = 0;
  for (const run of runs) {
    const jobId = run.externalId!;
    let request: Record<string, unknown> | undefined;
    try {
      request = JSON.parse(run.externalMeta ?? "{}").videoJob?.request;
    } catch {
      request = undefined;
    }
    const where = `${run.challenge.slug} · ${run.model} · ${jobId}`;
    let state: VideoJobState;
    try {
      state = await checkVideoJob(jobId, { model: run.model, request });
    } catch (err) {
      console.log(`✗ ${where}: ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }
    if (state.status === "pending" || state.status === "in_progress") {
      console.log(`… ${where}: ${state.status}`);
      continue;
    }
    if (state.status === "failed") {
      console.log(`✗ ${where}: failed — ${state.message}`);
      if (!dryRun && run.status !== "failed") {
        await markRunFailed({ runId: run.id, startedAt: run.startedAt, errMeta: { message: state.message } });
      }
      if (!dryRun) await recordVideoJobBilling(run.id, jobId);
      continue;
    }
    if (state.status !== "completed") continue;
    console.log(`✓ ${where}: finished, ${state.result.videos?.length ?? 0} clip(s), $${state.result.costUsd}`);
    if (dryRun) continue;
    const { missingImage } = await persistFirstTurn({
      runId: run.id,
      model: run.model,
      openingPrompt: run.challengeVersion?.openingPrompt ?? "",
      // The wait was this script's, not the model's: no duration rather than a wrong one.
      startedAt: null,
      result: state.result,
      logTag: "video-poll",
    });
    if (missingImage) console.log(`  ✗ ${missingImage}`);
    else collected++;
  }
  if (!dryRun) console.log(`\n${collected} collected`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
