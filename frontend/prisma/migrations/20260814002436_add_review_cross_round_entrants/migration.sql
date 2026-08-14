-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_SessionReview" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "arenaSessionId" TEXT NOT NULL,
    "challengeId" TEXT NOT NULL,
    "judgeModel" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "errorMessage" TEXT,
    "evidenceMode" TEXT NOT NULL DEFAULT 'no-input',
    "entrantRunIds" TEXT,
    "historySince" DATETIME,
    "historyCount" INTEGER NOT NULL DEFAULT 0,
    "hookLine" TEXT,
    "sections" TEXT,
    "slides" TEXT,
    "blindMap" TEXT,
    "quoteChecks" TEXT,
    "recoveryNote" TEXT,
    "operatorNote" TEXT,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "costUsd" REAL NOT NULL DEFAULT 0,
    "rawResponse" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SessionReview_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "Challenge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_SessionReview" ("arenaSessionId", "blindMap", "challengeId", "costUsd", "createdAt", "errorMessage", "evidenceMode", "hookLine", "id", "inputTokens", "judgeModel", "operatorNote", "outputTokens", "quoteChecks", "rawResponse", "recoveryNote", "sections", "slides", "status", "updatedAt") SELECT "arenaSessionId", "blindMap", "challengeId", "costUsd", "createdAt", "errorMessage", "evidenceMode", "hookLine", "id", "inputTokens", "judgeModel", "operatorNote", "outputTokens", "quoteChecks", "rawResponse", "recoveryNote", "sections", "slides", "status", "updatedAt" FROM "SessionReview";
DROP TABLE "SessionReview";
ALTER TABLE "new_SessionReview" RENAME TO "SessionReview";
CREATE INDEX "SessionReview_arenaSessionId_idx" ON "SessionReview"("arenaSessionId");
CREATE INDEX "SessionReview_challengeId_idx" ON "SessionReview"("challengeId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
