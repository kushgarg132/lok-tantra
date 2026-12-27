# Rollback: 20261227140000_candidate_results (Story 10.7)

The migration adds `CandidateRecord.status` (every stored row becomes `contested`), lets `personId` be empty for NOTA, adds two
CHECK constraints and one partial unique index, and re-creates the view `GroupCandidate` with the same columns and a filter.
It adds the `eci-results` row of the Source register. It drops and rewrites nothing.

## If the migration fails

Nothing is left behind. Fix the cause, then:

```bash
npx prisma migrate resolve --rolled-back 20261227140000_candidate_results
npx prisma migrate deploy
```

## Roll back after it applied

The previous image runs on the new schema as long as there is no NOTA, withdrawn or rejected row (it would read them as candidates).
To remove the change itself, restore the `pre-10-7` dump (as in `docs/deployment.md`) and redeploy the previous image.
