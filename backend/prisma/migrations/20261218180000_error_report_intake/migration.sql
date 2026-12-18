-- Story 13.4: ChangeProposal kind (existing rows are feed proposals: 'source') and the hashed status token of an error report.
-- AlterTable
ALTER TABLE "ChangeProposal" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'source',
ADD COLUMN     "reportTokenHash" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "ChangeProposal_reportTokenHash_key" ON "ChangeProposal"("reportTokenHash");


-- CreateIndex
CREATE INDEX "ChangeProposal_kind_matchKey_status_idx" ON "ChangeProposal"("kind", "matchKey", "status");
