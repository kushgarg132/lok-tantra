---
baseline_commit: 47251af
---

# Story 13.1: Coverage Snapshots and Page

Status: review

<!-- Created 2026-12-20 from epics.md (Story 13.1, UX-DR33, CV-FR-17), architecture.md D36, Story 8.9 (lib/data/coverage.ts), implementation-readiness-report-2026-12-16-rev2 (CV-FR-17 note), and a read of worker/, routes/views/, frontend app/place and components/coverage. -->

## Story

As Aman,
I want to see how complete and fresh the record is,
so that I know what LokTantra can and cannot tell me.

Implements: CV-FR-17; D36; UX-DR33.

## Acceptance Criteria

1. Daily worker job writes `CoverageSnapshot` from `lib/data/coverage.ts` (8.9).
2. `GET /api/coverage` (revalidate 3,600 s) and `/coverage`: every Tier and District with equal prominence; Local Body "not covered"; the page shows its refresh time.

## Decisions (change only with a note in the Dev Agent Record)

- **D-1 Snapshot shape.** `CoverageSnapshot { id, takenAt, report Json }`: `report` is the whole-country `CoverageReport` of 8.9 (Layers, Layer + Tier, State + Layer + Tier, oldest Last Checked per Layer). One JSON row, not a row per figure: the page reads it whole and the shape is already the API's. Rows are kept as history (a few KB a day); no purge.
- **D-2 Schedule.** Own BullMQ queue `coverage-snapshot` in the worker (not `source-sync`: that queue's jobs are adapter runs). Daily 03:30 Asia/Kolkata; one job at worker start while the table is empty, so the page is not blank for a day after the first deploy. 3 attempts a minute apart, then the worker's dlq alert.
- **D-3 Revalidate.** The AC says 3,600 s. The page uses `FACT_REVALIDATE` (360 s) instead, and `/coverage` and `/api/coverage` get `FACT_CACHE` in `next.config.mjs`: the page names States (Jurisdiction Facts), and the CV-FR-20 / Story 13.7 promise is that a hidden Fact leaves cached pages within 10 minutes (`fact-revalidate.test.ts` checks every page reading the API). The snapshot changes once a day, so the cost is one small cached read per 6 minutes. Owner: raise to 3,600 only by listing the page in that test's `NOT_FACT`, accepting a one-hour hide delay.
- **D-4 Suppression.** The snapshot is computed through `getCoverage()` (hidden Facts left out at write time). At read time `getCoverageSnapshot()` also drops State rows whose Jurisdiction was hidden since (by code); their Offices stay in the Layer and Tier totals until the next snapshot. Counts carry no other Fact.
- **D-5 Public, no flag.** `/coverage` and `/api/coverage` are not behind `COVERAGE_PUBLIC`: the exposure rule (epics.md, M18) lists the surfaces it gates and this is not one; the page shows counts and State names only. No nav or footer link yet (the footer nav is "Legal"); Story 13.10 decides where it is linked.
- **D-6 Equal prominence.** The same card for every Layer (5) and every Layer + Tier (10), whether it has Offices or not: an empty one says "No offices recorded yet" instead of being left out. Local Body is always "Not covered" (no Local Body feed until Epic 11). States are one table, every row the same. Shares round down to 0.1% (8.9: never round up to meet a target).

## Tasks / Subtasks

- [x] Task 1: `CoverageSnapshot` model + hand-written migration `20261221010200_coverage_snapshot` (new table only) (AC: 1)
- [x] Task 2: `saveCoverageSnapshot()` / `getCoverageSnapshot()` in `lib/data/coverage.ts`; wire type `CoverageView` in `shared/src/types/views/coverage.ts` (8.9's `CoverageReport` moved there); classified in `suppression.contract.test.ts` with a fixture snapshot naming a hidden State (AC: 1, 2)
- [x] Task 3: `worker/coverage-snapshot.ts` (queue, schedule, first-run job) registered in `worker/index.ts` with shutdown and dlq routing (AC: 1)
- [x] Task 4: `GET /api/coverage` (`routes/coverage.ts`, Zod strict empty query) (AC: 2)
- [x] Task 5: `/coverage` page + `components/coverage/CoverageReport.tsx`, strings `coverage.*` in `messages/en.json`, Cache-Control in `next.config.mjs` (AC: 2)
- [x] Task 6: Tests (job, data reader/writer, route, page, cache headers); `docs/api-reference.md`, `docs/etl-pipelines.md` queue table

## Dev Notes

- Fact tables are read only in `lib/data` (P3). `CoverageSnapshot` is not a Fact table but its reader lives there too, so the contract test covers it and `/api/coverage`.
- No DB was available: the migration is hand-written; `prisma validate` and `prisma generate` pass. Deploy runs `prisma migrate deploy` as usual (new table, no backup needed: nothing dropped or rewritten).
- The oldest Last Checked per Layer (rev2 readiness note on CV-FR-17) is shown on each Layer card.

### References

- [Source: epics.md#Story 13.1, UX-DR33, CV-FR-17]
- [Source: architecture.md D36]
- [Source: 8-9-coverage-query-and-admin-report.md]

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Completion Notes List

- See Decisions D-1 to D-6; D-3 departs from the AC's 3,600 s on purpose.
- Not deployed. After deploy: `prisma migrate deploy`, rebuild `backend worker`; the worker writes the first snapshot at start.

### File List

New: `backend/prisma/migrations/20261221010200_coverage_snapshot/migration.sql`, `backend/src/routes/coverage.ts`, `backend/src/routes/__tests__/coverage.test.ts`, `backend/src/worker/coverage-snapshot.ts`, `backend/src/worker/__tests__/coverage-snapshot.test.ts`, `shared/src/types/views/coverage.ts`, `frontend/src/app/coverage/page.tsx`, `frontend/src/components/coverage/CoverageReport.tsx`, `frontend/src/components/coverage/__tests__/coverage-report.test.tsx`

Modified: `backend/prisma/schema.prisma`, `backend/src/app.ts`, `backend/src/lib/data/coverage.ts`, `backend/src/lib/data/__tests__/coverage.test.ts`, `backend/src/lib/data/__tests__/suppression.contract.test.ts`, `backend/src/worker/index.ts`, `frontend/messages/en.json`, `frontend/next.config.mjs`, `frontend/src/lib/api/__tests__/cache-headers.test.ts`, `docs/api-reference.md`, `docs/etl-pipelines.md`, `_bmad-output/implementation-artifacts/sprint-status.yaml`

### Change Log

- 2026-12-20: Story created and implemented; status review.
