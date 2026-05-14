-- Adds Challenge.chainMode to distinguish how follow-up submissions work:
--   "single"  — one-shot, no follow-ups.
--   "chat"    — multi-turn refinement (existing /api/runs/:id/refine behavior).
--   "sampler" — same opening prompt resubmitted N times, no shared history.
-- Backfill: any existing challenge with maxTurns > 1 is treated as "chat" so
-- prior multi-turn challenges keep working. All others default to "single".

ALTER TABLE "Challenge" ADD COLUMN "chainMode" TEXT NOT NULL DEFAULT 'single';

UPDATE "Challenge" SET "chainMode" = 'chat' WHERE "maxTurns" > 1;
