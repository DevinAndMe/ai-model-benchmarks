// Commit answers left in data/run-spool/ — paid answers whose database write
// failed. See lib/runSpool.ts for why the spool exists.
//
// For each file:
//   • run row committed as `completed` with a turn → the file is stale; delete it.
//   • run row missing (rolled back) → recreate it from the spooled row, then commit.
//   • run row present but not completed (failed, running, half-written) → drop any
//     partial turns and artifacts, then commit the answer through persistFirstTurn,
//     the same path a live run takes, so the row ends up exactly as it would have.

import { prisma } from "@/lib/db";
import { persistFirstTurn } from "@/lib/runExecution";
import { clearSpool, listSpool, markSpoolError } from "@/lib/runSpool";

export type RecoverOutcome = { runId: string; model: string; action: "stale" | "recovered" | "recreated" | "failed"; detail?: string };

// A file this young may belong to a process that is committing it right now
// (the spool is written a few milliseconds before the turn). Leave it alone.
const MIN_AGE_MS = 2 * 60 * 1000;

export async function recoverSpool(opts: { dryRun?: boolean; log?: (line: string) => void } = {}): Promise<RecoverOutcome[]> {
  const log = opts.log ?? ((line: string) => console.log(line));
  const out: RecoverOutcome[] = [];
  for (const s of listSpool()) {
    if (Date.now() - new Date(s.spooledAt).getTime() < MIN_AGE_MS) continue;
    const tag = `${s.runId} ${s.model} (${s.result.outputTokens} output tokens, ${s.result.response.length} chars, spooled ${s.spooledAt})`;
    try {
      const run = await prisma.run.findUnique({
        where: { id: s.runId },
        select: { status: true, _count: { select: { turns: true } } },
      });
      if (run && run.status === "completed" && run._count.turns > 0) {
        log(`  stale     ${tag}: already committed`);
        if (!opts.dryRun) clearSpool(s.runId);
        out.push({ runId: s.runId, model: s.model, action: "stale" });
        continue;
      }
      const action = run ? "recovered" : "recreated";
      log(`  ${action.padEnd(9)} ${tag}${run ? ` — row was ${run.status}` : " — row was missing"}${s.lastError ? `; last error: ${s.lastError}` : ""}`);
      if (opts.dryRun) {
        out.push({ runId: s.runId, model: s.model, action });
        continue;
      }
      if (!run) {
        await prisma.run.create({
          data: {
            id: s.runId,
            challengeId: s.runRow.challengeId,
            challengeVersionId: s.runRow.challengeVersionId,
            arenaSessionId: s.runRow.arenaSessionId,
            reasoningEffort: s.runRow.reasoningEffort,
            provider: s.runRow.provider,
            model: s.model,
            status: "running",
            startedAt: s.startedAt ? new Date(s.startedAt) : null,
          },
        });
      } else {
        await prisma.artifact.deleteMany({ where: { runId: s.runId } });
        await prisma.turn.deleteMany({ where: { runId: s.runId } });
      }
      await persistFirstTurn({
        runId: s.runId,
        model: s.model,
        openingPrompt: s.openingPrompt,
        startedAt: s.startedAt ? new Date(s.startedAt) : null,
        result: s.result,
        logTag: "run-recover",
      });
      clearSpool(s.runId);
      out.push({ runId: s.runId, model: s.model, action });
    } catch (err) {
      markSpoolError(s.runId, err);
      const detail = err instanceof Error ? err.message : String(err);
      log(`  FAILED    ${tag}: ${detail.slice(0, 300)} — the file stays; run again later`);
      out.push({ runId: s.runId, model: s.model, action: "failed", detail });
    }
  }
  return out;
}
