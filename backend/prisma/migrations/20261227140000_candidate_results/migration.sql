-- Story 10.7: NOTA, withdrawn and rejected nominations as CandidateRecord rows. Additive: every stored row is a contested
-- candidacy and keeps its values. Rollback in ROLLBACK.md. Take a verified backup first: backend/scripts/backup-db.sh pre-10-7

-- CreateEnum
CREATE TYPE "CandidateStatus" AS ENUM ('contested', 'withdrawn', 'rejected', 'nota');

-- AlterTable
ALTER TABLE "CandidateRecord" ADD COLUMN "status" "CandidateStatus" NOT NULL DEFAULT 'contested',
ALTER COLUMN "personId" DROP NOT NULL;

-- Only NOTA has no person, and only a contested candidacy has a result. Prisma does not manage CHECK constraints.
ALTER TABLE "CandidateRecord" ADD CONSTRAINT "CandidateRecord_nota_check" CHECK (("personId" IS NULL) = ("status" = 'nota')),
ADD CONSTRAINT "CandidateRecord_result_check" CHECK ("result" IS NULL OR "status" = 'contested');

-- One NOTA row per seat and Election (the unique key does not cover rows without a person). Prisma does not manage partial indexes.
CREATE UNIQUE INDEX "CandidateRecord_nota_key" ON "CandidateRecord"("electionId", "jurisdictionId") WHERE "status" = 'nota';

-- Same columns as before (Story 10.4); a withdrawn or rejected nomination is not a candidacy. NOTA has no Person to join.
CREATE OR REPLACE VIEW "GroupCandidate" AS
SELECT p."id" AS "personId", p."name" AS "personName",
       c."id" AS "candidateRecordId", c."jurisdictionId", c."partyName", c."votes", c."voteShare", c."result",
       e."id" AS "electionId", e."type" AS "electionType", e."year",
       a."id" AS "affidavitId", a."totalAssets", a."totalLiabilities", a."filingUrl", a."sourceId", a."lastCheckedAt"
FROM "CandidateRecord" c
JOIN "Person" p ON p."id" = c."personId"
JOIN "Election" e ON e."id" = c."electionId"
LEFT JOIN "Affidavit" a ON a."candidateRecordId" = c."id"
WHERE c."status" = 'contested';

-- Source register row, as for the other adapters.
INSERT INTO "DataSource" ("id", "name", "url", "publisher", "urlPattern", "attributionText", "permissionStatus", "fallback")
VALUES
  ('src_eci_results', 'eci-results', 'https://results.eci.gov.in', 'Election Commission of India', NULL,
   'Election results as displayed by the Election Commission of India. The final figures of a seat are in its Form 20.', 'unknown',
   'Manual import of a saved seat page (html) or of a typed result (json)')
ON CONFLICT ("name") DO UPDATE SET
  "url" = EXCLUDED."url", "publisher" = EXCLUDED."publisher", "urlPattern" = EXCLUDED."urlPattern",
  "attributionText" = EXCLUDED."attributionText", "permissionStatus" = EXCLUDED."permissionStatus", "fallback" = EXCLUDED."fallback";
