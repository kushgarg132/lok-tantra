# Rollback: 20261227100000_candidate_record (Story 10.3)

The migration creates `CandidateRecord`, moves the `ElectionCandidate` rows into it and drops the old table.

## If the migration fails

It stops when a candidate's `Constituency` has no Jurisdiction, or when one person stands twice in one seat of one election
(unique key). Nothing is left behind. Fix the named rows, then:

```bash
npx prisma migrate resolve --rolled-back 20261227100000_candidate_record
npx prisma migrate deploy
```

## Roll back after it applied

Restore the `pre-10-3` dump (as in `docs/deployment.md`) and redeploy the previous image. If `CandidateRecord` is still empty,
this is enough: `DROP TABLE "CandidateRecord"; DROP TYPE "CandidateResult";`, create `ElectionCandidate` as in `0_init`,
delete this migration's row from `_prisma_migrations`, and redeploy the previous image.
