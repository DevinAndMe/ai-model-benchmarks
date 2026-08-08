-- AlterTable
ALTER TABLE "Benchmark" ADD COLUMN "reviewModel" TEXT;

-- CreateTable
CREATE TABLE "SessionReview" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "arenaSessionId" TEXT NOT NULL,
    "challengeId" TEXT NOT NULL,
    "judgeModel" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "errorMessage" TEXT,
    "hookLine" TEXT,
    "sections" TEXT,
    "slides" TEXT,
    "blindMap" TEXT,
    "quoteChecks" TEXT,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "costUsd" REAL NOT NULL DEFAULT 0,
    "rawResponse" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SessionReview_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "Challenge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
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
    "openingPrompt" TEXT,
    "scoringMethod" TEXT NOT NULL DEFAULT 'numeric',
    "maxScore" INTEGER NOT NULL DEFAULT 100,
    "majorVersion" INTEGER NOT NULL DEFAULT 1,
    "minorVersion" INTEGER NOT NULL DEFAULT 0,
    "chainMode" TEXT NOT NULL DEFAULT 'single',
    "visibility" TEXT NOT NULL DEFAULT 'public',
    "maxTurns" INTEGER NOT NULL DEFAULT 1,
    "reviewModel" TEXT,
    "autoReview" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Challenge_benchmarkId_fkey" FOREIGN KEY ("benchmarkId") REFERENCES "Benchmark" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Challenge" ("benchmarkId", "category", "chainMode", "createdAt", "description", "details", "id", "majorVersion", "maxScore", "maxTurns", "minorVersion", "mode", "openingPrompt", "scoringMethod", "slug", "title", "type", "updatedAt", "visibility") SELECT "benchmarkId", "category", "chainMode", "createdAt", "description", "details", "id", "majorVersion", "maxScore", "maxTurns", "minorVersion", "mode", "openingPrompt", "scoringMethod", "slug", "title", "type", "updatedAt", "visibility" FROM "Challenge";
DROP TABLE "Challenge";
ALTER TABLE "new_Challenge" RENAME TO "Challenge";
CREATE UNIQUE INDEX "Challenge_slug_key" ON "Challenge"("slug");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "SessionReview_arenaSessionId_idx" ON "SessionReview"("arenaSessionId");

-- CreateIndex
CREATE INDEX "SessionReview_challengeId_idx" ON "SessionReview"("challengeId");
