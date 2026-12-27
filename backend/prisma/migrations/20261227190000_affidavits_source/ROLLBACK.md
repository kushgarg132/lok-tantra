# Rollback: 20261227190000_affidavits_source (Story 10.10)

The migration adds the `affidavits` row of the Source register. It changes no table and no other row.

## If the migration fails

Nothing is left behind. Fix the cause, then:

```bash
npx prisma migrate resolve --rolled-back 20261227190000_affidavits_source
npx prisma migrate deploy
```

## Roll back after it applied

Leave the row: the previous image does not read it. If affidavits were imported, undo their batches on the Applied tab first,
because the previous image cannot show their Source correctly.
