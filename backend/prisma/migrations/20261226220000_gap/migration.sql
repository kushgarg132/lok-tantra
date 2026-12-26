-- Story 12.6 (D24): questions Ask could not answer. New table only; no existing data is touched.
CREATE TABLE "Gap" (
    "id" TEXT NOT NULL,
    "question" TEXT,
    "intent" TEXT,
    "slots" JSONB NOT NULL,
    "office" TEXT,
    "layer" "PositionLayer",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Gap_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Gap_createdAt_idx" ON "Gap"("createdAt");
