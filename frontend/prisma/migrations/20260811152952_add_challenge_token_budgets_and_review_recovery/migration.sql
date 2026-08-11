-- AlterTable
ALTER TABLE "Challenge" ADD COLUMN "defaultMaxTokens" INTEGER;
ALTER TABLE "Challenge" ADD COLUMN "reviewMaxTokens" INTEGER;

-- AlterTable
ALTER TABLE "SessionReview" ADD COLUMN "recoveryNote" TEXT;
