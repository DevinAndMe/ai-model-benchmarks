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
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Challenge_benchmarkId_fkey" FOREIGN KEY ("benchmarkId") REFERENCES "Benchmark" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Challenge" ("benchmarkId", "category", "chainMode", "createdAt", "description", "details", "id", "majorVersion", "maxScore", "maxTurns", "minorVersion", "mode", "openingPrompt", "scoringMethod", "slug", "title", "type", "updatedAt") SELECT "benchmarkId", "category", "chainMode", "createdAt", "description", "details", "id", "majorVersion", "maxScore", "maxTurns", "minorVersion", "mode", "openingPrompt", "scoringMethod", "slug", "title", "type", "updatedAt" FROM "Challenge";
DROP TABLE "Challenge";
ALTER TABLE "new_Challenge" RENAME TO "Challenge";
CREATE UNIQUE INDEX "Challenge_slug_key" ON "Challenge"("slug");
CREATE TABLE "new_Run" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "challengeId" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'openrouter',
    "runDate" DATETIME,
    "billingMode" TEXT,
    "manualNotes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "startedAt" DATETIME,
    "completedAt" DATETIME,
    "durationMs" INTEGER,
    "totalInputTokens" INTEGER NOT NULL DEFAULT 0,
    "totalOutputTokens" INTEGER NOT NULL DEFAULT 0,
    "totalCostUsd" REAL NOT NULL DEFAULT 0,
    "finalScore" REAL,
    "scoreLabel" TEXT,
    "scoreNotes" TEXT,
    "errorMessage" TEXT,
    "openrouterId" TEXT,
    "providerName" TEXT,
    "resolvedModel" TEXT,
    "finishReason" TEXT,
    "challengeVersionId" TEXT,
    "externalId" TEXT,
    "externalMeta" TEXT,
    "visibility" TEXT NOT NULL DEFAULT 'private',
    "arenaSessionId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Run_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "Challenge" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Run_challengeVersionId_fkey" FOREIGN KEY ("challengeVersionId") REFERENCES "ChallengeVersion" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Run" ("billingMode", "challengeId", "challengeVersionId", "completedAt", "createdAt", "durationMs", "errorMessage", "externalId", "externalMeta", "finalScore", "finishReason", "id", "manualNotes", "model", "openrouterId", "provider", "providerName", "resolvedModel", "runDate", "scoreLabel", "scoreNotes", "startedAt", "status", "totalCostUsd", "totalInputTokens", "totalOutputTokens", "updatedAt") SELECT "billingMode", "challengeId", "challengeVersionId", "completedAt", "createdAt", "durationMs", "errorMessage", "externalId", "externalMeta", "finalScore", "finishReason", "id", "manualNotes", "model", "openrouterId", "provider", "providerName", "resolvedModel", "runDate", "scoreLabel", "scoreNotes", "startedAt", "status", "totalCostUsd", "totalInputTokens", "totalOutputTokens", "updatedAt" FROM "Run";
DROP TABLE "Run";
ALTER TABLE "new_Run" RENAME TO "Run";
CREATE INDEX "Run_arenaSessionId_idx" ON "Run"("arenaSessionId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- Grandfather pre-existing runs as "public": everything in dev.db before this
-- migration was already mirrored wholesale to the public site by
-- db:publish-snapshot, so keeping them public preserves the status quo. Only
-- runs created after this migration default to 'private'.
UPDATE "Run" SET "visibility" = 'public';
