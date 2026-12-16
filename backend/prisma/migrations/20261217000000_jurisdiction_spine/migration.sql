-- CreateEnum
CREATE TYPE "PositionLayer" AS ENUM ('UNION', 'PARLIAMENT', 'STATE', 'DISTRICT', 'LOCAL_BODY');

-- CreateEnum
CREATE TYPE "PositionTier" AS ENUM ('A', 'B');

-- CreateEnum
CREATE TYPE "JurisdictionKind" AS ENUM ('INDIA', 'STATE', 'DISTRICT', 'AC', 'PC', 'LOCAL');

-- AlterTable
ALTER TABLE "Constituency" ADD COLUMN     "jurisdictionId" TEXT;

-- AlterTable
ALTER TABLE "Position" ADD COLUMN     "historyFrom" INTEGER,
ADD COLUMN     "jurisdictionId" TEXT,
ADD COLUMN     "layer" "PositionLayer",
ADD COLUMN     "seatNo" INTEGER,
ADD COLUMN     "tier" "PositionTier";

-- AlterTable
ALTER TABLE "StateUT" ADD COLUMN     "jurisdictionId" TEXT;

-- CreateTable
CREATE TABLE "Jurisdiction" (
    "id" TEXT NOT NULL,
    "kind" "JurisdictionKind" NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parentId" TEXT,
    "validFrom" TIMESTAMP(3),
    "validTo" TIMESTAMP(3),
    "reservation" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Jurisdiction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JurisdictionAlias" (
    "id" TEXT NOT NULL,
    "jurisdictionId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lang" TEXT NOT NULL,
    "script" TEXT NOT NULL,

    CONSTRAINT "JurisdictionAlias_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vacancy" (
    "id" TEXT NOT NULL,
    "positionId" TEXT NOT NULL,
    "from_date" TIMESTAMP(3) NOT NULL,
    "to_date" TIMESTAMP(3),
    "sourceId" TEXT,
    "sourceUpdatedAt" TIMESTAMP(3),
    "lastCheckedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Vacancy_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Jurisdiction_code_key" ON "Jurisdiction"("code");

-- CreateIndex
CREATE INDEX "Jurisdiction_parentId_idx" ON "Jurisdiction"("parentId");

-- CreateIndex
CREATE INDEX "Jurisdiction_kind_idx" ON "Jurisdiction"("kind");

-- CreateIndex
CREATE INDEX "JurisdictionAlias_name_idx" ON "JurisdictionAlias"("name");

-- CreateIndex
CREATE UNIQUE INDEX "JurisdictionAlias_jurisdictionId_name_lang_key" ON "JurisdictionAlias"("jurisdictionId", "name", "lang");

-- CreateIndex
CREATE INDEX "Vacancy_positionId_from_date_to_date_idx" ON "Vacancy"("positionId", "from_date", "to_date");

-- CreateIndex
CREATE UNIQUE INDEX "Constituency_jurisdictionId_key" ON "Constituency"("jurisdictionId");

-- CreateIndex
CREATE INDEX "Position_jurisdictionId_idx" ON "Position"("jurisdictionId");

-- CreateIndex
CREATE UNIQUE INDEX "Position_institutionId_jurisdictionId_seatNo_key" ON "Position"("institutionId", "jurisdictionId", "seatNo");

-- CreateIndex
CREATE UNIQUE INDEX "StateUT_jurisdictionId_key" ON "StateUT"("jurisdictionId");

-- AddForeignKey
ALTER TABLE "Position" ADD CONSTRAINT "Position_jurisdictionId_fkey" FOREIGN KEY ("jurisdictionId") REFERENCES "Jurisdiction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Jurisdiction" ADD CONSTRAINT "Jurisdiction_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Jurisdiction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JurisdictionAlias" ADD CONSTRAINT "JurisdictionAlias_jurisdictionId_fkey" FOREIGN KEY ("jurisdictionId") REFERENCES "Jurisdiction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vacancy" ADD CONSTRAINT "Vacancy_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "Position"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StateUT" ADD CONSTRAINT "StateUT_jurisdictionId_fkey" FOREIGN KEY ("jurisdictionId") REFERENCES "Jurisdiction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Constituency" ADD CONSTRAINT "Constituency_jurisdictionId_fkey" FOREIGN KEY ("jurisdictionId") REFERENCES "Jurisdiction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Backfill existing Positions (Story 8.3), then enforce NOT NULL.
-- Stop on a surprise row instead of guessing a tier: every existing Position must sit under a central Institution.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "Position" p JOIN "Institution" i ON i."id" = p."institutionId"
    WHERE i."level" NOT IN ('central')
  ) THEN
    RAISE EXCEPTION 'Position backfill: found a Position under a non-central Institution; map its layer/tier by hand';
  END IF;
END $$;

-- The India Jurisdiction is created here so existing Union/Parliament Positions can point at it; the seed upserts on code.
INSERT INTO "Jurisdiction" ("id", "kind", "code", "name", "updatedAt")
VALUES ('c' || substr(md5(random()::text || clock_timestamp()::text), 1, 24), 'INDIA', 'IN', 'India', CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

UPDATE "Position" p
SET "layer" = CASE WHEN i."slug" IN ('lok-sabha', 'rajya-sabha', 'parliament') THEN 'PARLIAMENT'::"PositionLayer" ELSE 'UNION'::"PositionLayer" END,
    "tier" = 'A'::"PositionTier",
    "jurisdictionId" = (SELECT "id" FROM "Jurisdiction" WHERE "code" = 'IN')
FROM "Institution" i
WHERE i."id" = p."institutionId";

ALTER TABLE "Position" ALTER COLUMN "layer" SET NOT NULL;
ALTER TABLE "Position" ALTER COLUMN "tier" SET NOT NULL;
