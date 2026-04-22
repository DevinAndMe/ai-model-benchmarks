-- CreateTable
CREATE TABLE "OpenRouterModel" (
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
    "isManual" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "fetchedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "OpenRouterModel_openrouterCreatedAt_idx" ON "OpenRouterModel"("openrouterCreatedAt");

-- CreateIndex
CREATE INDEX "OpenRouterModel_group_idx" ON "OpenRouterModel"("group");
