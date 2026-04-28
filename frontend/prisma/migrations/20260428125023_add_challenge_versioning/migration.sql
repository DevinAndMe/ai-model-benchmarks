-- Add major.minor challenge versioning. The Int `Challenge.version` becomes
-- `majorVersion` + `minorVersion`. Each version snapshot lives in a new
-- ChallengeVersion table, and runs reference the snapshot they were executed
-- against via `Run.challengeVersionId` instead of the previous denormalized
-- `Run.challengeVersion` int.

-- 1. ChallengeVersion: immutable snapshot rows.
CREATE TABLE "ChallengeVersion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "challengeId" TEXT NOT NULL,
    "majorVersion" INTEGER NOT NULL,
    "minorVersion" INTEGER NOT NULL,
    "openingPrompt" TEXT NOT NULL,
    "changeNote" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChallengeVersion_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "Challenge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ChallengeVersion_challengeId_majorVersion_minorVersion_key"
    ON "ChallengeVersion"("challengeId", "majorVersion", "minorVersion");
CREATE INDEX "ChallengeVersion_challengeId_idx"
    ON "ChallengeVersion"("challengeId");

-- 2. Backfill: one row per existing Challenge at its current version. Older
-- prompt revisions weren't recorded, so the placeholder note is "changes".
INSERT INTO "ChallengeVersion" ("id", "challengeId", "majorVersion", "minorVersion", "openingPrompt", "changeNote", "createdAt")
SELECT
    'cv_' || lower(hex(randomblob(12))),
    "id",
    "version",
    0,
    COALESCE("openingPrompt", ''),
    'changes',
    "createdAt"
FROM "Challenge";

-- 3. Replace Challenge.version (Int) with majorVersion + minorVersion.
ALTER TABLE "Challenge" ADD COLUMN "majorVersion" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Challenge" ADD COLUMN "minorVersion" INTEGER NOT NULL DEFAULT 0;
UPDATE "Challenge" SET "majorVersion" = "version";
ALTER TABLE "Challenge" DROP COLUMN "version";

-- 4. Replace Run.challengeVersion (Int) with Run.challengeVersionId (FK).
ALTER TABLE "Run" ADD COLUMN "challengeVersionId" TEXT REFERENCES "ChallengeVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
UPDATE "Run" SET "challengeVersionId" = (
    SELECT cv."id"
    FROM "ChallengeVersion" cv
    WHERE cv."challengeId" = "Run"."challengeId"
      AND cv."majorVersion" = "Run"."challengeVersion"
      AND cv."minorVersion" = 0
);
ALTER TABLE "Run" DROP COLUMN "challengeVersion";
