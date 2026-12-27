# Rollback: 20261227120000_affidavit (Story 10.4)

The migration drops `Person.assets` and `Person.criminalCases`, and creates `Affidavit`, `AffidavitCase` and the view
`GroupCandidate`.

## If the migration fails

It stops when a person still has a value in one of the two columns. Nothing is left behind. Export the values first:

```bash
docker exec -i shared-postgres sh -c 'psql -U "$POSTGRES_USER" loktantra' > ~/backups/loktantra/person-affidavits-pre-10-4.csv <<'SQL'
COPY (SELECT id, name, assets, "criminalCases" FROM "Person" WHERE assets IS NOT NULL OR "criminalCases" IS NOT NULL ORDER BY id) TO STDOUT WITH CSV HEADER
SQL
```

Check the file, set the two columns to NULL, then:

```bash
npx prisma migrate resolve --rolled-back 20261227120000_affidavit
npx prisma migrate deploy
```

## Roll back after it applied

Restore the `pre-10-4` dump (as in `docs/deployment.md`) and redeploy the previous image. If `Affidavit` is still empty, this is
enough: `DROP VIEW "GroupCandidate"; DROP TABLE "AffidavitCase"; DROP TABLE "Affidavit";`, then
`ALTER TABLE "Person" ADD COLUMN "assets" JSONB, ADD COLUMN "criminalCases" JSONB;`, delete this migration's row from
`_prisma_migrations`, and redeploy the previous image.
