-- Story 10.4 (D12): Affidavit and AffidavitCase replace Person.assets and Person.criminalCases (0 values on 2026-12-27).
-- Rollback in ROLLBACK.md. Take a verified backup first: backend/scripts/backup-db.sh pre-10-4
-- One implicit transaction: a value still in the old columns stops it and leaves the DB exactly as before.

LOCK TABLE "Person" IN ACCESS EXCLUSIVE MODE;

DO $$
DECLARE
  n INTEGER;
BEGIN
  -- No candidacy is on record yet, so no value could have a known election: export it (command in ROLLBACK.md), then clear it.
  SELECT count(*) INTO n FROM "Person" WHERE ("assets" IS NOT NULL AND "assets" <> 'null') OR ("criminalCases" IS NOT NULL AND "criminalCases" <> 'null');
  IF n > 0 THEN
    RAISE EXCEPTION 'Story 10.4: % people still have assets or criminalCases: export them as in ROLLBACK.md, then migrate', n;
  END IF;
END $$;

-- AlterTable
ALTER TABLE "Person" DROP COLUMN "assets",
DROP COLUMN "criminalCases";

-- CreateTable
CREATE TABLE "Affidavit" (
    "id" TEXT NOT NULL,
    "candidateRecordId" TEXT NOT NULL,
    "totalAssets" BIGINT,
    "totalLiabilities" BIGINT,
    "education" TEXT,
    "caseCount" INTEGER,
    "filingUrl" TEXT NOT NULL,
    "sourceId" TEXT,
    "sourceUpdatedAt" TIMESTAMP(3),
    "lastCheckedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Affidavit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AffidavitCase" (
    "id" TEXT NOT NULL,
    "affidavitId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "sections" TEXT,
    "status" TEXT,
    "sourceId" TEXT,
    "sourceUpdatedAt" TIMESTAMP(3),
    "lastCheckedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AffidavitCase_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Affidavit_candidateRecordId_key" ON "Affidavit"("candidateRecordId");

-- CreateIndex
CREATE INDEX "Affidavit_sourceId_idx" ON "Affidavit"("sourceId");

-- CreateIndex
CREATE INDEX "AffidavitCase_sourceId_idx" ON "AffidavitCase"("sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "AffidavitCase_affidavitId_position_key" ON "AffidavitCase"("affidavitId", "position");

-- AddForeignKey
ALTER TABLE "Affidavit" ADD CONSTRAINT "Affidavit_candidateRecordId_fkey" FOREIGN KEY ("candidateRecordId") REFERENCES "CandidateRecord"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Affidavit" ADD CONSTRAINT "Affidavit_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "DataSource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AffidavitCase" ADD CONSTRAINT "AffidavitCase_affidavitId_fkey" FOREIGN KEY ("affidavitId") REFERENCES "Affidavit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AffidavitCase" ADD CONSTRAINT "AffidavitCase_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "DataSource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- What a group table may read about its members and their candidacies (P6): no column about declared cases, ever.
-- Prisma does not manage views: a later change to one of these columns drops and re-creates it in its own migration.
CREATE VIEW "GroupCandidate" AS
SELECT p."id" AS "personId", p."name" AS "personName",
       c."id" AS "candidateRecordId", c."jurisdictionId", c."partyName", c."votes", c."voteShare", c."result",
       e."id" AS "electionId", e."type" AS "electionType", e."year",
       a."id" AS "affidavitId", a."totalAssets", a."totalLiabilities", a."filingUrl", a."sourceId", a."lastCheckedAt"
FROM "CandidateRecord" c
JOIN "Person" p ON p."id" = c."personId"
JOIN "Election" e ON e."id" = c."electionId"
LEFT JOIN "Affidavit" a ON a."candidateRecordId" = c."id";
