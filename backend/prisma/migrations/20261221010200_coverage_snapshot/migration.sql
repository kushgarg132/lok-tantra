-- Story 13.1 (D36): daily Coverage snapshots. New table only; no existing data is touched.
CREATE TABLE "CoverageSnapshot" (
    "id" TEXT NOT NULL,
    "takenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "report" JSONB NOT NULL,

    CONSTRAINT "CoverageSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CoverageSnapshot_takenAt_idx" ON "CoverageSnapshot"("takenAt");
