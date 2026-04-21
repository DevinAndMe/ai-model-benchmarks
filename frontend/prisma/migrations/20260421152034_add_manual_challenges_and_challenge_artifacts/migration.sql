-- AlterTable
ALTER TABLE "Run" ADD COLUMN "billingMode" TEXT;
ALTER TABLE "Run" ADD COLUMN "manualNotes" TEXT;
ALTER TABLE "Run" ADD COLUMN "runDate" DATETIME;

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Artifact" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT,
    "attemptId" TEXT,
    "challengeId" TEXT,
    "type" TEXT NOT NULL,
    "label" TEXT,
    "url" TEXT,
    "content" TEXT,
    "mimeType" TEXT,
    "sizeBytes" INTEGER,
    "metadata" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Artifact_runId_fkey" FOREIGN KEY ("runId") REFERENCES "Run" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Artifact_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "Attempt" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Artifact_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "Challenge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Artifact" ("attemptId", "content", "createdAt", "id", "label", "metadata", "mimeType", "runId", "sizeBytes", "type", "url") SELECT "attemptId", "content", "createdAt", "id", "label", "metadata", "mimeType", "runId", "sizeBytes", "type", "url" FROM "Artifact";
DROP TABLE "Artifact";
ALTER TABLE "new_Artifact" RENAME TO "Artifact";
CREATE TABLE "new_Challenge" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "benchmarkId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "details" TEXT,
    "type" TEXT NOT NULL,
    "category" TEXT,
    "mode" TEXT NOT NULL DEFAULT 'automatic',
    "promptTemplate" TEXT,
    "scoringMethod" TEXT NOT NULL DEFAULT 'numeric',
    "maxScore" INTEGER NOT NULL DEFAULT 100,
    "version" INTEGER NOT NULL DEFAULT 1,
    "maxAttempts" INTEGER NOT NULL DEFAULT 1,
    "retryPenaltyPct" INTEGER NOT NULL DEFAULT 10,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Challenge_benchmarkId_fkey" FOREIGN KEY ("benchmarkId") REFERENCES "Benchmark" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Challenge" ("benchmarkId", "category", "createdAt", "description", "id", "maxAttempts", "maxScore", "promptTemplate", "retryPenaltyPct", "scoringMethod", "slug", "title", "type", "updatedAt", "version") SELECT "benchmarkId", "category", "createdAt", "description", "id", "maxAttempts", "maxScore", "promptTemplate", "retryPenaltyPct", "scoringMethod", "slug", "title", "type", "updatedAt", "version" FROM "Challenge";
DROP TABLE "Challenge";
ALTER TABLE "new_Challenge" RENAME TO "Challenge";
CREATE UNIQUE INDEX "Challenge_slug_key" ON "Challenge"("slug");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
