-- AlterTable
ALTER TABLE "ChangeProposal" ADD COLUMN     "batchId" TEXT,
ADD COLUMN     "reviewGroup" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "ReviewBatch" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "op" TEXT NOT NULL,
    "reviewGroup" TEXT NOT NULL DEFAULT '',
    "sampleIds" TEXT[],
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMP(3),

    CONSTRAINT "ReviewBatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReviewBatch_approvedAt_idx" ON "ReviewBatch"("approvedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewBatch_runId_entityType_op_reviewGroup_key" ON "ReviewBatch"("runId", "entityType", "op", "reviewGroup");

-- CreateIndex
CREATE INDEX "ChangeProposal_runId_idx" ON "ChangeProposal"("runId");

-- CreateIndex
CREATE INDEX "ChangeProposal_batchId_idx" ON "ChangeProposal"("batchId");

-- CreateIndex
CREATE INDEX "ChangeProposal_reviewNote_idx" ON "ChangeProposal" USING HASH ("reviewNote");

-- AddForeignKey
ALTER TABLE "ChangeProposal" ADD CONSTRAINT "ChangeProposal_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ReviewBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewBatch" ADD CONSTRAINT "ReviewBatch_runId_fkey" FOREIGN KEY ("runId") REFERENCES "UpdateRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

