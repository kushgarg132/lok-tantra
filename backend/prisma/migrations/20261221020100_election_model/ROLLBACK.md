# Rollback: 20261221020100_election_model (Story 10.1)

The migration adds `Election.jurisdictionId`, `kind` and `status`, backfills them, adds one
`assembly` Election per `StateAssemblyElection` row, and swaps the unique key
`(year, type)` for `(jurisdictionId, year, type, kind)`. No existing column or row is dropped or
rewritten in place except the three new columns. `ElectionResult`, `ElectionSummary`,
`PartyElectionResult`, `StateElectionResult` and `StateAssemblyElection` are untouched.

## Before deploy

```bash
backend/scripts/backup-db.sh pre-10-1   # verified dump in ~/backups/loktantra/
```

## If the migration fails

It stops with `RAISE EXCEPTION 'Story 10.1: ...'` on a row it cannot map (an Election of a type
other than `lok_sabha`, a missing `IN` Jurisdiction while Elections exist, or a
`StateAssemblyElection` whose State has no Jurisdiction). Fix the named rows (seed
`npm run db:seed:jurisdictions`, or correct the State name), then mark and re-run:

```bash
npx prisma migrate resolve --rolled-back 20261221020100_election_model
npx prisma migrate deploy
```

The migration runs in one explicit `BEGIN ... COMMIT`, so a failure leaves nothing behind.

## Roll back after it applied

Option A (whole DB, safest if nothing else was written since): restore the `pre-10-1` dump
(`pg_restore --clean` into `loktantra`, as in `docs/deployment.md`) and redeploy the previous image.

Option B (SQL, keeps later writes elsewhere). Only valid while no Election exists that the old key
cannot hold, i.e. no `bye` row and no second Jurisdiction for the same `(year, type)`, and no
`ElectionCandidate` points at an `assembly` Election:

```sql
BEGIN;
DELETE FROM "Election" WHERE "type" = 'assembly';          -- the rows this migration (or seed-jurisdictions) added
ALTER TABLE "Election" DROP CONSTRAINT "Election_jurisdictionId_fkey";
DROP INDEX "Election_jurisdictionId_year_type_kind_key";
ALTER TABLE "Election" DROP COLUMN "jurisdictionId", DROP COLUMN "kind", DROP COLUMN "status";
DROP TYPE "ElectionKind";
DROP TYPE "ElectionStatus";
CREATE UNIQUE INDEX "Election_year_type_key" ON "Election"("year", "type");
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261221020100_election_model';
COMMIT;
```

Then deploy a build without this migration and the schema change (the admin route
`/api/admin/elections` and `seed-jurisdictions`' Election step go with it).
