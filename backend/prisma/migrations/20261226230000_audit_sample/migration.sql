-- Story 13.2 (CV-NFR-2, V4): the accuracy audit's samples. New type and table only; no existing data is touched.
CREATE TYPE "AuditVerdict" AS ENUM ('CORRECT', 'WRONG', 'UNVERIFIED');

CREATE TABLE "AuditSample" (
    "id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "layer" "PositionLayer" NOT NULL,
    "tier" "PositionTier" NOT NULL,
    "jurisdictionId" TEXT,
    "tenureId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "positionId" TEXT NOT NULL,
    "holderName" TEXT NOT NULL,
    "office" TEXT NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "startDateApproximate" BOOLEAN NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "drawnAt" TIMESTAMP(3) NOT NULL,
    "verdict" "AuditVerdict",
    "secondSourceUrl" TEXT,
    "note" TEXT,
    "checkedBy" TEXT,
    "checkedAt" TIMESTAMP(3),

    CONSTRAINT "AuditSample_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AuditSample_month_layer_idx" ON "AuditSample"("month", "layer");
