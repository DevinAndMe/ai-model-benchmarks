-- AlterTable
ALTER TABLE "Challenge" ADD COLUMN "keepPrivate" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "Run_challengeId_idx" ON "Run"("challengeId");

-- CreateIndex
CREATE INDEX "Turn_runId_turnNumber_idx" ON "Turn"("runId", "turnNumber");

-- CreateIndex
CREATE INDEX "Artifact_runId_idx" ON "Artifact"("runId");

-- CreateIndex
CREATE INDEX "Artifact_turnId_idx" ON "Artifact"("turnId");

-- CreateIndex
CREATE INDEX "Artifact_challengeId_idx" ON "Artifact"("challengeId");
