-- AlterTable
ALTER TABLE "ChangeProposal" ADD COLUMN     "aiInput" JSONB,
ADD COLUMN     "aiKeys" TEXT[] DEFAULT ARRAY[]::TEXT[];
