-- AlterTable
ALTER TABLE "Position" ADD COLUMN     "catalogueKey" TEXT;

-- CreateTable
CREATE TABLE "Portfolio" (
    "id" TEXT NOT NULL,
    "tenureId" TEXT NOT NULL,
    "ministry" TEXT NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3),
    "startDateApproximate" BOOLEAN NOT NULL DEFAULT false,
    "sourceId" TEXT,
    "sourceUpdatedAt" TIMESTAMP(3),
    "lastCheckedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Portfolio_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Portfolio_tenureId_idx" ON "Portfolio"("tenureId");

-- CreateIndex
CREATE INDEX "Portfolio_sourceId_idx" ON "Portfolio"("sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "Portfolio_tenureId_ministry_startDate_key" ON "Portfolio"("tenureId", "ministry", "startDate");

-- CreateIndex
CREATE UNIQUE INDEX "Position_catalogueKey_key" ON "Position"("catalogueKey");

-- AddForeignKey
ALTER TABLE "Portfolio" ADD CONSTRAINT "Portfolio_tenureId_fkey" FOREIGN KEY ("tenureId") REFERENCES "Tenure"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Portfolio" ADD CONSTRAINT "Portfolio_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "DataSource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

