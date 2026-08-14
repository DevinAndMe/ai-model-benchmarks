-- Reasoning effort for the Round Review judge: settable per challenge, recorded
-- per review.
--
-- Nullable with no backfill, same as the entrant-side columns: NULL means "no
-- `reasoning` field was sent, so the provider's own default applied", which is
-- what every review fired before now did. The judge's effort is kept separate
-- from the entrants' because the judge is the instrument, not the thing being
-- measured.

-- AlterTable
ALTER TABLE "Challenge" ADD COLUMN "reviewReasoningEffort" TEXT;

-- AlterTable
ALTER TABLE "SessionReview" ADD COLUMN "judgeReasoningEffort" TEXT;
