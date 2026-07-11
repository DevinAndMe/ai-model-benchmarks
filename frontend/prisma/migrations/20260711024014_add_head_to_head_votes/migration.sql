-- CreateTable
CREATE TABLE "HeadToHeadVote" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "challengeId" TEXT NOT NULL,
    "runAId" TEXT NOT NULL,
    "runBId" TEXT NOT NULL,
    "winner" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HeadToHeadVote_challengeId_fkey" FOREIGN KEY ("challengeId") REFERENCES "Challenge" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HeadToHeadVote_runAId_fkey" FOREIGN KEY ("runAId") REFERENCES "Run" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HeadToHeadVote_runBId_fkey" FOREIGN KEY ("runBId") REFERENCES "Run" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "HeadToHeadVote_challengeId_idx" ON "HeadToHeadVote"("challengeId");
