-- Rename the Attempt concept to Turn, rename promptTemplate → openingPrompt and
-- maxAttempts → maxTurns on Challenge, drop the now-redundant refinementPrompt
-- column (its user-facing content moves into userMessage), and add a messages
-- JSON column on Turn to hold full chat state per turn.

-- 1. For refinement turns (turn 2+), the user's actual message was stored in
-- refinementPrompt; promptSent held a flattened "Previous response:\n..." blob.
-- Overwrite promptSent with refinementPrompt so the rename below keeps the
-- useful data.
UPDATE "Attempt" SET "promptSent" = "refinementPrompt" WHERE "refinementPrompt" IS NOT NULL;

-- 2. Rename table Attempt → Turn. SQLite ≥ 3.25 updates FK references in other
-- tables (e.g. Artifact.attemptId) automatically during RENAME TO.
ALTER TABLE "Attempt" RENAME TO "Turn";

-- 3. Rename columns on Turn.
ALTER TABLE "Turn" RENAME COLUMN "attemptNumber" TO "turnNumber";
ALTER TABLE "Turn" RENAME COLUMN "promptSent"    TO "userMessage";

-- 4. Add messages (JSON string). Nullable — existing rows stay null and the UI
-- falls back to rendering userMessage/response flat.
ALTER TABLE "Turn" ADD COLUMN "messages" TEXT;

-- 5. Drop the now-redundant refinementPrompt column.
ALTER TABLE "Turn" DROP COLUMN "refinementPrompt";

-- 6. Rename columns on Challenge.
ALTER TABLE "Challenge" RENAME COLUMN "promptTemplate" TO "openingPrompt";
ALTER TABLE "Challenge" RENAME COLUMN "maxAttempts"    TO "maxTurns";

-- 7. Rename the FK column on Artifact to match the renamed parent.
ALTER TABLE "Artifact" RENAME COLUMN "attemptId" TO "turnId";
