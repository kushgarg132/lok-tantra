-- AlterTable
ALTER TABLE "UpdateRun" ADD COLUMN     "importMeta" JSONB,
ADD COLUMN     "shrunk" JSONB,
ADD COLUMN     "trigger" TEXT NOT NULL DEFAULT 'schedule';

