-- CreateTable
CREATE TABLE "Suppression" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "noticeRef" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Suppression_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Suppression_entityType_idx" ON "Suppression"("entityType");

-- CreateIndex
CREATE UNIQUE INDEX "Suppression_entityType_entityId_field_key" ON "Suppression"("entityType", "entityId", "field");
