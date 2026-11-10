// A model's answer, on disk, from the moment it arrives until its run row commits.
//
// The response is the one thing in a run that cannot be fetched again. OpenRouter's
// GET /api/v1/generation?id= returns tokens, cost and host for a call, not the text,
// and the id itself only arrives with the response. So if the database write after
// a 20-minute, paid answer fails, the answer is gone.
//
// That happened on 2026-11-10: three batch-run processes started in the same second,
// one of them was left holding an open write transaction on dev.db, and the other
// two would have lost their answers at write time had the stuck process not been
// stopped. The stuck process's own answer (Nex-N2.6 on neon-unicorn-frappuccino) was
// lost when it was.
//
// So executeRun writes the result here before any database write and deletes it
// after the run row commits. A file left behind is an answer the database does not
// have; `pnpm run-recover` commits it, and batch-run runs that recovery at start.

import fs from "node:fs";
import path from "node:path";
import type { RunModelResult } from "@/lib/openrouter";

// RUN_SPOOL_DIR in the environment points tests at a scratch folder.
export const RUN_SPOOL_DIR = process.env.RUN_SPOOL_DIR ?? path.join(process.cwd(), "data", "run-spool");

export type SpooledRun = {
  version: 1;
  runId: string;
  model: string;
  openingPrompt: string;
  startedAt: string | null;
  spooledAt: string;
  /**
   * The run row as it was created, so recovery can recreate it when the row
   * itself was rolled back (the 2026-11-10 case: a row written inside a
   * transaction that never committed).
   */
  runRow: {
    challengeId: string;
    challengeVersionId: string | null;
    arenaSessionId: string | null;
    reasoningEffort: string | null;
    provider: string;
  };
  /** Set when a commit was attempted and failed. */
  lastError?: string;
  result: RunModelResult;
};

const fileFor = (runId: string) => path.join(RUN_SPOOL_DIR, `${runId}.json`);

/** Write the answer to disk. Never throws: a failed spool must not fail the run. */
export function spoolResult(opts: {
  runId: string;
  model: string;
  openingPrompt: string;
  startedAt: Date | null;
  runRow: SpooledRun["runRow"];
  result: RunModelResult;
}): string | null {
  try {
    fs.mkdirSync(RUN_SPOOL_DIR, { recursive: true });
    const body: SpooledRun = {
      version: 1,
      runId: opts.runId,
      model: opts.model,
      openingPrompt: opts.openingPrompt,
      startedAt: opts.startedAt ? opts.startedAt.toISOString() : null,
      spooledAt: new Date().toISOString(),
      runRow: opts.runRow,
      result: opts.result,
    };
    const file = fileFor(opts.runId);
    // Write then rename, so a crash mid-write never leaves half a file that
    // recovery would choke on.
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(body));
    fs.renameSync(`${file}.tmp`, file);
    return file;
  } catch (err) {
    console.error(`[run-spool] could not write ${opts.runId}:`, err);
    return null;
  }
}

/** Note on the spool file why its commit failed, so recovery can print it. */
export function markSpoolError(runId: string, error: unknown) {
  try {
    const file = fileFor(runId);
    if (!fs.existsSync(file)) return;
    const body = JSON.parse(fs.readFileSync(file, "utf8")) as SpooledRun;
    body.lastError = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(body));
    fs.renameSync(`${file}.tmp`, file);
  } catch {
    // The answer is still in the file; only the note is lost.
  }
}

/** Delete the file once the run row has committed. */
export function clearSpool(runId: string) {
  try {
    fs.rmSync(fileFor(runId), { force: true });
  } catch (err) {
    console.error(`[run-spool] could not delete ${runId}:`, err);
  }
}

export function listSpool(): SpooledRun[] {
  if (!fs.existsSync(RUN_SPOOL_DIR)) return [];
  const out: SpooledRun[] = [];
  for (const name of fs.readdirSync(RUN_SPOOL_DIR)) {
    if (!name.endsWith(".json")) continue;
    try {
      out.push(JSON.parse(fs.readFileSync(path.join(RUN_SPOOL_DIR, name), "utf8")) as SpooledRun);
    } catch (err) {
      console.error(`[run-spool] unreadable ${name}:`, err);
    }
  }
  return out;
}
