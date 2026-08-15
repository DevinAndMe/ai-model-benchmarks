-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Benchmark" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "color" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "reviewModel" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Benchmark" ("color", "createdAt", "description", "id", "reviewModel", "slug", "title", "updatedAt") SELECT "color", "createdAt", "description", "id", "reviewModel", "slug", "title", "updatedAt" FROM "Benchmark";
DROP TABLE "Benchmark";
ALTER TABLE "new_Benchmark" RENAME TO "Benchmark";
CREATE UNIQUE INDEX "Benchmark_slug_key" ON "Benchmark"("slug");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
