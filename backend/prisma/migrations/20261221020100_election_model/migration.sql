-- Story 10.1 (V1): Election per Jurisdiction, with status and kind. Hand-written; rollback in ROLLBACK.md.
-- Take a verified backup first: backend/scripts/backup-db.sh pre-10-1
-- One explicit transaction: a RAISE in the backfill leaves the DB exactly as before.
BEGIN;

-- CreateEnum
CREATE TYPE "ElectionStatus" AS ENUM ('scheduled', 'counting', 'declared');

-- CreateEnum
CREATE TYPE "ElectionKind" AS ENUM ('general', 'bye');

-- Columns nullable first, so existing rows can be backfilled.
ALTER TABLE "Election" ADD COLUMN "jurisdictionId" TEXT,
ADD COLUMN "kind" "ElectionKind",
ADD COLUMN "status" "ElectionStatus";

-- DropIndex (before the backfill: several States vote in one year)
DROP INDEX "Election_year_type_key";

-- Backfill. A row that cannot be mapped stops the migration (nothing is dropped or guessed).
DO $$
DECLARE
  india TEXT;
  bad TEXT;
BEGIN
  -- 1. Existing rows: only Lok Sabha general elections are known (nothing in the code writes another type).
  SELECT string_agg(DISTINCT "type", ', ') INTO bad FROM "Election" WHERE "type" IS DISTINCT FROM 'lok_sabha';
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'Story 10.1: Election rows of unknown type (%): map them to a Jurisdiction by hand, then migrate', bad;
  END IF;
  SELECT "id" INTO india FROM "Jurisdiction" WHERE "code" = 'IN';
  IF india IS NULL AND EXISTS (SELECT 1 FROM "Election") THEN
    RAISE EXCEPTION 'Story 10.1: Jurisdiction IN missing: run npm run db:seed:jurisdictions, then migrate';
  END IF;
  UPDATE "Election" SET "jurisdictionId" = india, "kind" = 'general', "status" = 'declared';

  -- 2. One Election per StateAssemblyElection row, on that State's Jurisdiction:
  --    StateUT.name -> StateUT.jurisdictionId, else the STATE Jurisdiction of that exact name
  --    (a scalar subquery: two STATE Jurisdictions of one name raise an error, never a guess).
  CREATE TEMP TABLE "_sae_jurisdiction" AS
  SELECT s."id", s."state", s."year", s."totalSeats", s."turnout",
         COALESCE(
           (SELECT u."jurisdictionId" FROM "StateUT" u WHERE u."name" = s."state"),
           (SELECT j."id" FROM "Jurisdiction" j WHERE j."kind" = 'STATE' AND j."name" = s."state")
         ) AS "jurisdictionId"
  FROM "StateAssemblyElection" s;

  SELECT string_agg(format('%s %s', "state", "year"), ', ' ORDER BY "state", "year") INTO bad
  FROM "_sae_jurisdiction" WHERE "jurisdictionId" IS NULL;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'Story 10.1: StateAssemblyElection rows with no State Jurisdiction (%): seed or alias the State, then migrate', bad;
  END IF;

  -- id: Prisma's cuid() is client-side; a prefixed md5 of the source row keeps it stable and unique.
  INSERT INTO "Election" ("id", "jurisdictionId", "year", "type", "kind", "status", "totalSeats", "turnout")
  SELECT 'sae_' || md5(m."id"), m."jurisdictionId", m."year", 'assembly', 'general', 'declared', m."totalSeats", m."turnout"
  FROM "_sae_jurisdiction" m;

  DROP TABLE "_sae_jurisdiction";
END $$;

-- AlterTable
ALTER TABLE "Election" ALTER COLUMN "jurisdictionId" SET NOT NULL,
ALTER COLUMN "kind" SET NOT NULL,
ALTER COLUMN "kind" SET DEFAULT 'general',
ALTER COLUMN "status" SET NOT NULL,
ALTER COLUMN "status" SET DEFAULT 'scheduled';

-- CreateIndex
CREATE UNIQUE INDEX "Election_jurisdictionId_year_type_kind_key" ON "Election"("jurisdictionId", "year", "type", "kind");

-- AddForeignKey
ALTER TABLE "Election" ADD CONSTRAINT "Election_jurisdictionId_fkey" FOREIGN KEY ("jurisdictionId") REFERENCES "Jurisdiction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
