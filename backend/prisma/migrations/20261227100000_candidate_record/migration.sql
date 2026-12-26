-- Story 10.3 (D12): CandidateRecord replaces ElectionCandidate (0 rows on 2026-12-26). Rollback in ROLLBACK.md.
-- Take a verified backup first: backend/scripts/backup-db.sh pre-10-3
-- Prisma sends the file as one implicit transaction: a row that cannot move stops it and leaves the DB exactly as before.
-- (With an explicit BEGIN the reason is lost: "current transaction is aborted".)

LOCK TABLE "ElectionCandidate" IN ACCESS EXCLUSIVE MODE;

-- CreateEnum
CREATE TYPE "CandidateResult" AS ENUM ('won', 'lost');

-- CreateTable
CREATE TABLE "CandidateRecord" (
    "id" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "electionId" TEXT NOT NULL,
    "jurisdictionId" TEXT NOT NULL,
    "partyName" TEXT,
    "votes" INTEGER,
    "voteShare" DECIMAL(5,2),
    "result" "CandidateResult",
    "sourceId" TEXT,
    "sourceUpdatedAt" TIMESTAMP(3),
    "lastCheckedAt" TIMESTAMP(3),
    "sourceUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CandidateRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CandidateRecord_personId_idx" ON "CandidateRecord"("personId");

-- CreateIndex
CREATE INDEX "CandidateRecord_jurisdictionId_idx" ON "CandidateRecord"("jurisdictionId");

-- CreateIndex
CREATE INDEX "CandidateRecord_sourceId_idx" ON "CandidateRecord"("sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "CandidateRecord_electionId_jurisdictionId_personId_key" ON "CandidateRecord"("electionId", "jurisdictionId", "personId");

-- AddForeignKey
ALTER TABLE "CandidateRecord" ADD CONSTRAINT "CandidateRecord_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateRecord" ADD CONSTRAINT "CandidateRecord_electionId_fkey" FOREIGN KEY ("electionId") REFERENCES "Election"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateRecord" ADD CONSTRAINT "CandidateRecord_jurisdictionId_fkey" FOREIGN KEY ("jurisdictionId") REFERENCES "Jurisdiction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateRecord" ADD CONSTRAINT "CandidateRecord_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "DataSource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

DO $$
DECLARE
  bad TEXT;
BEGIN
  SELECT string_agg(DISTINCT c."name", ', ') INTO bad
  FROM "ElectionCandidate" e JOIN "Constituency" c ON c."id" = e."constituencyId" WHERE c."jurisdictionId" IS NULL;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'Story 10.3: candidates in constituencies without a Jurisdiction (%): link them, then migrate', bad;
  END IF;

  -- The old table had no Source, so the provenance stays null. "Lost" only where the election is declared.
  INSERT INTO "CandidateRecord" ("id", "personId", "electionId", "jurisdictionId", "partyName", "votes", "result", "updatedAt")
  SELECT e."id", e."personId", e."electionId", c."jurisdictionId", p."name", e."votes",
         (CASE WHEN e."isWinner" THEN 'won' WHEN x."status" = 'declared' THEN 'lost' END)::"CandidateResult", e."updatedAt"
  FROM "ElectionCandidate" e
  JOIN "Constituency" c ON c."id" = e."constituencyId"
  JOIN "PoliticalParty" p ON p."id" = e."partyId"
  JOIN "Election" x ON x."id" = e."electionId";

  IF (SELECT count(*) FROM "ElectionCandidate") <> (SELECT count(*) FROM "CandidateRecord") THEN
    RAISE EXCEPTION 'Story 10.3: not every ElectionCandidate row moved';
  END IF;
END $$;

-- DropTable
DROP TABLE "ElectionCandidate";
