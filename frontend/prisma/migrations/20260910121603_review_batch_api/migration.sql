-- AlterTable
ALTER TABLE "SessionReview" ADD COLUMN "batchId" TEXT;
ALTER TABLE "SessionReview" ADD COLUMN "transportNote" TEXT;

-- CreateIndex
CREATE INDEX "SessionReview_batchId_idx" ON "SessionReview"("batchId");
