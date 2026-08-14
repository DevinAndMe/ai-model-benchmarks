-- Reasoning effort, recorded per run and settable per challenge.
--
-- Both columns are nullable with no backfill, deliberately: NULL means "no
-- `reasoning` field was sent, so the provider's own default applied", which is
-- exactly what every pre-existing run did. Any backfilled value would be a
-- guess, and the response never echoed the effort back to check it against.

-- AlterTable
ALTER TABLE "Run" ADD COLUMN "reasoningEffort" TEXT;

-- AlterTable
ALTER TABLE "Challenge" ADD COLUMN "defaultReasoningEffort" TEXT;
