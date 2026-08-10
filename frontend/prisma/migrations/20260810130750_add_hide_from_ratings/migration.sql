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
    "hideFromRatings" BOOLEAN NOT NULL DEFAULT false,
    "maxTurns" INTEGER NOT NULL DEFAULT 1,
    "reviewModel" TEXT,
    "autoReview" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Challenge_benchmarkId_fkey" FOREIGN KEY ("benchmarkId") REFERENCES "Benchmark" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Challenge" ("autoReview", "benchmarkId", "category", "chainMode", "createdAt", "description", "details", "id", "majorVersion", "maxScore", "maxTurns", "minorVersion", "mode", "openingPrompt", "reviewModel", "scoringMethod", "slug", "title", "type", "updatedAt", "visibility") SELECT "autoReview", "benchmarkId", "category", "chainMode", "createdAt", "description", "details", "id", "majorVersion", "maxScore", "maxTurns", "minorVersion", "mode", "openingPrompt", "reviewModel", "scoringMethod", "slug", "title", "type", "updatedAt", "visibility" FROM "Challenge";
DROP TABLE "Challenge";
ALTER TABLE "new_Challenge" RENAME TO "Challenge";
CREATE UNIQUE INDEX "Challenge_slug_key" ON "Challenge"("slug");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
