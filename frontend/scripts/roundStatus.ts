// What a round already holds — the one definition of "this model answered".
//
// Shared by batch-run (which must not re-run and re-pay for a column the round
// already has) and batch-retry (which must not skip a column it doesn't). Those
// two are exact opposites reading the same fact, so they cannot be allowed to
// disagree about it: a drift here bills twice on one side and silently drops a
// repair on the other.

import { prisma } from "@/lib/db";

/**
 * Did this run actually put an answer in the round?
 *
 * Text is only half of it. An image or audio run's answer is an ARTIFACT and
 * its text response is empty BY DESIGN — runImageModel returns `response: ""`
 * because /api/v1/images has no message body, and the image+text models
 * returned no caption either. So the old text-only test called every completed
 * image column unanswered, which silently defeated the duplicate guard in
 * resolveItem: an extend re-ran models that had already answered and paid for
 * them a second time. Measured 2026-08-26 on the-cat-on-the-sofa round
 * f1a920c1 — google/gemini-3-pro-image ran twice, at $0.137 each.
 *
 * Generated artifacts are turn-level; persistInputMedia deliberately files the
 * round's INPUTS at run level with no turnId, so that is the discriminator and
 * an attached reference can never be mistaken for an answer.
 *
 * The original reason for looking past `status` still holds and is kept: a run
 * that spends its whole ceiling on reasoning and emits nothing is recorded
 * `completed` with an empty answer, and both callers promise to allow that
 * repair.
 */
export function producedAnswer(run: {
  status: string;
  turns: { response: string }[];
  artifacts: { turnId: string | null }[];
}): boolean {
  if (run.status !== "completed") return false;
  if ((run.turns[0]?.response ?? "").trim() !== "") return true;
  return run.artifacts.some((a) => a.turnId !== null);
}

/** Per-model state of one arena round, for a caller deciding what still needs running. */
export type RoundColumn = {
  model: string;
  answered: boolean;
  /** Every status this model recorded in the round, oldest first — a retried
   *  column has more than one, and "failed, then completed" is a repair that
   *  already happened. */
  statuses: string[];
  /** The last error recorded by an attempt that produced nothing, if any. */
  lastError: string | null;
  /**
   * The status of the most recent attempt. The one to read when deciding
   * whether to act, because a column that failed and was then retried is
   * described by its latest attempt, not by the worst thing that ever
   * happened to it.
   */
  latestStatus: string;
};

/** Still with us: a call in progress, or one never dispatched. */
export function isInFlight(column: RoundColumn): boolean {
  return column.latestStatus === "running" || column.latestStatus === "pending";
}

/**
 * Handed to the OpenRouter Batch API and not answered yet.
 *
 * Deliberately NOT the same as in-flight. A queued column is already paid for
 * and lands within 24 hours via `pnpm batch-poll`; re-running it buys a second
 * copy of the same answer. Waiting is the only correct response.
 */
export function isQueued(column: RoundColumn): boolean {
  return column.latestStatus === "queued";
}

/**
 * One row per model that has ever been attempted in `arenaSessionId`.
 *
 * A model gets ONE row however many times it ran: the Arena's session restore
 * keeps one column per model and lets a later run supersede an earlier one, so
 * "failed at 03:04, completed at 03:06" is a column that has an answer, not two
 * columns. Anything that treats those as separate re-runs a good answer.
 */
export async function roundColumns(arenaSessionId: string): Promise<RoundColumn[]> {
  const runs = await prisma.run.findMany({
    where: { arenaSessionId },
    orderBy: { createdAt: "asc" },
    select: {
      model: true,
      status: true,
      errorMessage: true,
      turns: { select: { response: true }, orderBy: { turnNumber: "asc" }, take: 1 },
      artifacts: { select: { turnId: true } },
    },
  });

  const byModel = new Map<string, RoundColumn>();
  for (const run of runs) {
    const col = byModel.get(run.model) ?? {
      model: run.model,
      answered: false,
      statuses: [],
      lastError: null,
      latestStatus: run.status,
    };
    col.statuses.push(run.status);
    col.latestStatus = run.status; // runs come back oldest first, so the last wins
    if (producedAnswer(run)) col.answered = true;
    else if (run.errorMessage) col.lastError = run.errorMessage;
    byModel.set(run.model, col);
  }
  return [...byModel.values()];
}
