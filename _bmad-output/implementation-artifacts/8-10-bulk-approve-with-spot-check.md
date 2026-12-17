---
baseline_commit: 34c042cbf9abdab9855ecaf3a07e31be9c5bb404
---

# Story 8.10: Bulk Approve with Spot-Check

Status: done

<!-- Created by the bmad-create-story workflow 2026-12-17 from epics.md Part II (Story 8.10 and its users 8.11, 10.5, 10.7, 10.10), CV-FR-21, architecture.md D21, review-epics-part2-quality.md M8 and M19, and a read of lib/updater/{review,run,guard,match,contract,types}.ts, rules/, apply/, routes/admin-updates.ts, UpdateReview.tsx and the Prisma schema. -->

## Story

As Kush,
I want to approve a large reviewed batch safely,
so that first imports do not take weeks.

## Acceptance Criteria

1. In the Review Queue, Kush can bulk-approve one run's group (e.g. one State, one election) only after a spot-check: the system draws 10 random proposals from the group (all if fewer), Kush approves each individually, and any rejection blocks the bulk action.
2. Bulk-applied proposals go through the applier, are undoable as one batch, and write one `auditEvent` listing the count.

## Tasks / Subtasks

- [x] Task 1: Schema (additive migration): `ReviewBatch`, `ChangeProposal.reviewGroup`, `batchId`; `Proposal.group` in the adapter contract (AC: 1, 2)
- [x] Task 2: `lib/updater/spot-check.ts`: draw once per group, state read from the sampled proposals (AC: 1)
- [x] Task 3: `lib/updater/bulk.ts`: approve the rest, undo as one batch, list batches (AC: 1, 2)
- [x] Task 4: `review.ts`: held runs list their groups; "Approve all" no longer applies unseen changes; a blocked group's changes show in the review list (AC: 1)
- [x] Task 5: Routes with audit; `UpdateReview.tsx` (AC: 1, 2)
- [x] Task 6: Tests, a real-Postgres check, docs

### Review Findings

Code review 2026-12-17 (fresh-context reviewer, three lenses, 18 mutants, real Postgres 16). No wrong data on the normal paths.

- [x] [Review][Patch, high] A rejected or undone change came back by itself when the same data was parsed again, which every approval of a person causes. The last human decision now stands until the Source sends different data. This replaces "rejection is not sticky" of Story 5.3 [backend/src/lib/updater/run.ts]
- [x] [Review][Patch] Two undos of one batch at once each reported the other's work as failures: 409 while a run or undo of the source is in progress. The time limit in the comment is now the measured one [backend/src/lib/updater/bulk.ts]
- [x] [Review][Patch] The Applied tab showed only the 20 newest batches: now 100, with a count of the rest [frontend/src/components/admin/UpdateReview.tsx]
- [x] [Review][Patch] Two leftovers of a killed approval or undo are picked up by the next try [backend/src/lib/updater/bulk.ts, apply/undo.ts]
- [x] [Review][Patch] A person update matched to someone else passed the spot-check [backend/src/lib/updater/review.ts]
- [x] [Review][Patch] "N could not apply" disappeared with its card: shown at page level [frontend/src/components/admin/UpdateReview.tsx]
- [x] [Review][Patch] Batch undo runs newest first; the audit row has the whole batch's count after an interruption; tests for the group's boundary [backend/src/lib/updater/bulk.ts]
- [x] [Review][Defer] Bulk approval and undo run inside the request: about 2,000 undos fit in Nginx's 60 s. Move to a queue job before 10.7 and 10.10
- [x] [Review][Defer] A run held by the guard is the only way into bulk approval. 8.11's first import is held; 10.5 and 10.7 need a "wait for review" marker per row, so that one run can apply some rows and queue others

## Dev Notes

### Decisions

- **Group** = one run + entity type + op + the adapter's label (`Proposal.group`, "" when it sends none). One kind of row per group, so closes cannot hide among creates, and people can be approved before the tenures that need them.
- **Only clean proposals** (no failed check) can be bulk-approved. A possible duplicate, an unmatched person or an overlap needs its own answer; a sample of 10 says nothing about the others. Story 10.5 adds its "first import" policy check here when it exists.
- **"Approve all" on a held run** (Story 5.3) applied everything without a look, which would bypass AC 1. The run-level approval now only accepts lower row counts (Story 8.8), once the changes are handled.
- **What fails a spot-check**: a rejection (AC 1), and also an edit, a re-match to another person or an undo, because each says the source row was wrong. The state is computed from the sampled proposals, not stored.
- **One draw per group for good** (unique key): a failed check cannot be drawn again until it passes.
- **After a failed check** the rest of the group appears in the review list one by one; "Reject all" on the run still covers it.
- **Runs inside the request**, 200 proposals per transaction. Interrupted work can be repeated: it takes up what is left.
- **Undo** is one action over single undos (same refusals), not one transaction: what cannot be undone is listed with its reason.

### References

- [Source: epics.md#Story 8.10, #Story 10.5, #Story 10.7 AC 5, #Story 10.10 AC 3]
- [Source: architecture.md D21; review-epics-part2-quality.md M8, M19]

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Completion Notes List

- No adapter sends `group` yet, so a run's rows of one type and op form one group. 8.11 should label by State, 10.7 by Constituency or State, 10.10 by election.
- 10.10 asks for 30 sampled rows, not 10: `SAMPLE_SIZE` is a constant to turn into a parameter then.
- `batchId` is set before the rows apply, so an interruption cannot leave applied changes outside the batch's undo.
- Single and batch undo look their marker up by `reviewNote`: hash index added.
- Migration checked on a throwaway Postgres 16 (no drift). The integration test there covers held run, draw, approve, block, review list, bulk approval and undo.
- 1043 backend and 198 frontend tests pass; the 3 real-Postgres tests pass when `UPDATER_TEST_DATABASE_URL` is set (CI does not set it).
- Not done: a look at the screen in a browser, or a bulk approval of production data.

### File List

New: `backend/prisma/migrations/20261217152722_review_batch/migration.sql`, `backend/src/lib/updater/{spot-check,bulk}.ts`, `backend/src/lib/updater/__tests__/bulk.test.ts`, `frontend/src/components/admin/__tests__/update-review.test.tsx`

Modified: `backend/prisma/schema.prisma`, `backend/src/lib/updater/{contract,review,run,types}.ts`, `backend/src/lib/updater/apply/undo.ts`, `backend/src/lib/updater/__tests__/{fake-prisma,review.test,updater.integration.test}.ts`, `backend/src/routes/admin-updates.ts`, `backend/src/routes/__tests__/admin-updates.test.ts`, `frontend/src/components/admin/UpdateReview.tsx`, `shared/src/types/updater.ts`, `docs/{api-reference,etl-pipelines}.md`

### Change Log

- 2026-12-17: Story created.
- 2026-12-17: Implemented; status review.
- 2026-12-17: Code review: patches applied, 2 items deferred; status done.
