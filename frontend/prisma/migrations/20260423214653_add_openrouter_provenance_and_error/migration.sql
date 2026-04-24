-- AlterTable
ALTER TABLE "Run" ADD COLUMN "errorMessage" TEXT;
ALTER TABLE "Run" ADD COLUMN "finishReason" TEXT;
ALTER TABLE "Run" ADD COLUMN "openrouterId" TEXT;
ALTER TABLE "Run" ADD COLUMN "providerName" TEXT;
ALTER TABLE "Run" ADD COLUMN "resolvedModel" TEXT;

-- AlterTable
ALTER TABLE "Turn" ADD COLUMN "finishReason" TEXT;
ALTER TABLE "Turn" ADD COLUMN "openrouterId" TEXT;
ALTER TABLE "Turn" ADD COLUMN "providerName" TEXT;
ALTER TABLE "Turn" ADD COLUMN "rawResponse" TEXT;
ALTER TABLE "Turn" ADD COLUMN "resolvedModel" TEXT;
