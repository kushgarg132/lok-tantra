# Story 13.6: Hand Entry and Report Counts

Status: review

## Story

As Kush, I want to enter a breaking change by hand and see report patterns, so that I can act fast and spot campaigns.

**Implements:** CV-FR-21 (hand entry), CV-FR-4 (breaking change), CV-FR-19 (per-party counts); D21; M19.

## Acceptance Criteria

1. ADMIN hand entry creates a `ChangeProposal` (`kind: hand_entry`, Source URL required) applied through the applier; undoable; `auditEvent`.
2. The Review Queue shows Error Report counts grouped by the reported Person's party.

## What existed before this story

- Story 9.2 `hand-entry` import adapter (`backend/src/lib/updater/adapters/hand-entry.ts`): an ADMIN uploads a JSON file at `/admin/imports`; `POST /api/admin/imports` is `requireRole("ADMIN")`, requires an http(s) `url` (the Source URL, stored as `sourceUrl` on every proposal and row), writes an `updater.import` `AuditLog` row for every attempt, and queues the normal pipeline: rules, run guard, Review Queue, one applier, undo. Its proposals were stored with `kind: "source"`.
- Story 13.4 added `ChangeProposal.kind` (`source | error_report | hand_entry`, a `TEXT` column) and error reports (`kind: error_report`, `entityType` = Fact entity in PascalCase, `entityId` = Fact id).

So AC 1 lacked only the `kind` and a quick way to enter one change; AC 2 lacked everything.

## Decisions

- **No new write route.** The form builds a one-entry `hand-entry` file and posts it to the existing `POST /api/admin/imports` (adapter `hand-entry`). Validation stays in one place (the adapter's `fileSchema` and `parse`), and the ADMIN guard, Source URL check, `updater.import` audit row, queue, applier and undo are the existing ones. Key `hand-<epoch ms>`: each form entry is its own document (a hand-entry file is a delta, so no 80% check).
- **`kind: hand_entry`** is set in `run.ts` where proposals are created, for every proposal of the `hand-entry` adapter, from the form or an uploaded file. No migration: the column exists (13.4).
- **Form scope:** one entry of the four ops (`addTenure`, `endTenure`, `addVacancy`, `endVacancy`), person by QID + name or stored person id. Not in the form (use a file): several entries, a past term's `endDate`, `startDateApproximate`, `department`.
- **Counts:** `GET /api/admin/updates/report-counts` (`reportCountsByParty` in `lib/updater/report.ts`). Open reports only (`NEEDS_REVIEW`): that is what the queue holds. A report on a `Person`, `Tenure` or `ActivityRecord` counts for that Person (the Fact entities that name one Person); the Person's current `party` (`Person.partyId`), `null` = no party recorded. Reports on other Facts or on a deleted Person count as `notAboutPerson`. Not paginated: one row per party.
- **UI:** a "Hand entry" form above the file upload on `/admin/imports`; an "Open error reports by party" panel on the Review tab of `/admin/updates` (hidden when no report is open).

## Tasks / Subtasks

- [x] `run.ts`: `kind: "hand_entry"` on `hand-entry` proposals (AC 1)
- [x] Frontend `HandEntryForm` + `handEntryFile`/`handEntryError`/`submitHandEntry` in `import-model.ts`, on `/admin/imports` (AC 1)
- [x] `reportCountsByParty` + `GET /api/admin/updates/report-counts`; `ReportCounts` wire type in `shared/src/types/updater.ts` (AC 2)
- [x] `ReportCountsPanel` in `UpdateReview` (AC 2)
- [x] Tests: hand-entry run asserts `kind`/applied/undo; counts service (fake Prisma); route guard + response; frontend builder, validation, request and render tests
- [x] Docs: `docs/etl-pipelines.md` (hand-entry section), `docs/api-reference.md`

## Dev Notes

- Fake Prisma (`lib/updater/__tests__/fake-prisma.ts`) gains `politicalParty`; it has no relation selects, so the counts use flat `findMany` calls.
- Route test mocks `@/lib/updater/report` like the other lib modules.

### References

- epics.md Story 13.6; architecture.md D19, D21; Story 9.2 and 13.4 files; `docs/etl-pipelines.md#hand-entry`.

## Dev Agent Record

### Agent Model Used

claude-opus-5-5

### Completion Notes List

- AC 1: the existing hand-entry test "change of holder" now also asserts all three proposals are `kind: hand_entry`, `AUTO_APPLIED`, and the close is undone by `undo`. `auditEvent`: the import route's `updater.import` row (unchanged); review actions on a held hand entry are audited by the Review Queue routes.
- AC 2: counts verified on fake Prisma (Person, Tenure and ActivityRecord reports, no-party Person, Bill report, deleted Person, a rejected report and a feed proposal left out).
- No migration, no DB touched, nothing deployed.
- 13.4's deferred item "an accepted report drops out of every admin view" is not handled here (not an AC of 13.6).

### File List

- backend/src/lib/updater/run.ts
- backend/src/lib/updater/report.ts
- backend/src/routes/admin-updates.ts
- backend/src/lib/updater/__tests__/fake-prisma.ts
- backend/src/lib/updater/__tests__/report.test.ts
- backend/src/lib/updater/adapters/__tests__/hand-entry.test.ts
- backend/src/routes/__tests__/admin-updates.test.ts
- shared/src/types/updater.ts
- frontend/src/components/admin/HandEntryForm.tsx (new)
- frontend/src/components/admin/import-model.ts
- frontend/src/components/admin/UpdateReview.tsx
- frontend/src/app/admin/imports/page.tsx
- frontend/src/components/admin/__tests__/hand-entry-form.test.tsx (new)
- frontend/src/components/admin/__tests__/update-review.test.tsx
- docs/etl-pipelines.md
- docs/api-reference.md
- _bmad-output/implementation-artifacts/sprint-status.yaml
