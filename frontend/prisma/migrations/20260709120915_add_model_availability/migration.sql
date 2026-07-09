-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_OpenRouterModel" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "canonicalSlug" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "group" TEXT,
    "contextLength" INTEGER,
    "maxCompletionTokens" INTEGER,
    "primaryModality" TEXT,
    "inputModalities" TEXT NOT NULL,
    "outputModalities" TEXT NOT NULL,
    "supportedParameters" TEXT NOT NULL,
    "pricing" TEXT NOT NULL,
    "defaultParameters" TEXT,
    "openrouterCreatedAt" DATETIME NOT NULL,
    "knowledgeCutoff" TEXT,
    "expirationDate" TEXT,
    "huggingFaceId" TEXT,
    "isModerated" BOOLEAN NOT NULL DEFAULT false,
    "availableOnOpenRouter" BOOLEAN NOT NULL DEFAULT true,
    "lastSeenAt" DATETIME,
    "isManual" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "fetchedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_OpenRouterModel" ("canonicalSlug", "contextLength", "defaultParameters", "description", "expirationDate", "fetchedAt", "group", "huggingFaceId", "id", "inputModalities", "isManual", "isModerated", "knowledgeCutoff", "maxCompletionTokens", "name", "notes", "openrouterCreatedAt", "outputModalities", "pricing", "primaryModality", "supportedParameters") SELECT "canonicalSlug", "contextLength", "defaultParameters", "description", "expirationDate", "fetchedAt", "group", "huggingFaceId", "id", "inputModalities", "isManual", "isModerated", "knowledgeCutoff", "maxCompletionTokens", "name", "notes", "openrouterCreatedAt", "outputModalities", "pricing", "primaryModality", "supportedParameters" FROM "OpenRouterModel";
DROP TABLE "OpenRouterModel";
ALTER TABLE "new_OpenRouterModel" RENAME TO "OpenRouterModel";
CREATE INDEX "OpenRouterModel_openrouterCreatedAt_idx" ON "OpenRouterModel"("openrouterCreatedAt");
CREATE INDEX "OpenRouterModel_group_idx" ON "OpenRouterModel"("group");
CREATE INDEX "OpenRouterModel_availableOnOpenRouter_idx" ON "OpenRouterModel"("availableOnOpenRouter");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
