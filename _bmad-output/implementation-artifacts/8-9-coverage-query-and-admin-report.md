---
baseline_commit: 0835c62ca8b0bcc8dd37c897485cadc7f4aead24
---

# Story 8.9: Coverage Query and Admin Report

Status: done

<!-- Created by the bmad-create-story workflow 2026-12-17 from epics.md Part II (Story 8.9 and its users 8.11, 8.13, 9.x, 10.x, 11.x, 13.1), CV-PRD Glossary (Coverage, Vacant) and CV-FR-5/17, architecture.md V2 and D36, a read of lib/data/{suppression,tenure,tenure-rules,provenance,jurisdiction}.ts, routes/admin.ts and the Prisma schema, and live row counts. -->

## Story

As Kush,
I want Coverage computed from day one,
so that every feed's target can be checked as it lands.

## Acceptance Criteria

1. `lib/data/coverage.ts` (new; the existing `lib/updater/coverage.ts` gap helper for `report:tenures` stays) computes Coverage = Positions with a sourced open Tenure ÷ (Positions − open Vacancies), per Layer, Tier and State, plus the oldest `lastCheckedAt` per Layer.
2. ADMIN `GET /api/admin/coverage` returns it; fixture tests cover vacancies, closed Tenures and missing Sources.

## Tasks / Subtasks

- [x] Task 1: `getCoverage()` in `backend/src/lib/data/coverage.ts` (AC: 1)
  - [x] 1.1 One selective Position query (open Tenures and Vacancies nested), figures per Layer, per Layer + Tier, per State + Layer + Tier; `oldestLastChecked` per Layer.
  - [x] 1.2 Optional scope: `institution` (slug) and `seatsOnly`, for the per-House targets of 8.11 and 8.13.
  - [x] 1.3 Classify it in `suppression.contract.test.ts`; hidden Facts are left out.
- [x] Task 2: `GET /api/admin/coverage` under the ADMIN guard, Zod query, 404 for an unknown institution; card on `/admin` (AC: 2)
- [x] Task 3: Tests: vacancies, closed Tenures, missing Sources, State roll-up, closed Offices, route guard (AC: 1, 2)
- [x] Task 4: `docs/api-reference.md`; typecheck, full suites, lint

### Review Findings

Code review 2026-12-17 (fresh-context reviewer, three lenses, mutants in a detached worktree). No blockers.

- [x] [Review][Patch] Hiding one Position field (`institutionId`) made the whole report a 500; hidden `jurisdictionId`, `layer` or `tier` miscounted. Only whole-row hides apply to a Position here [backend/src/lib/data/coverage.ts]
- [x] [Review][Patch] A hidden `Jurisdiction.code` was still returned; `code` is now null then [backend/src/lib/data/coverage.ts]
- [x] [Review][Patch] Whole-day dates were compared with the clock time, so a Tenure ending today did not count; uses `todayInIndia()` like the graph and profile routes [backend/src/lib/data/coverage.ts]
- [x] [Review][Patch] Four test gaps found by mutants (hidden Institution, hidden own Jurisdiction, unchecked Vacancy, oldest date order) [backend/src/lib/data/__tests__/coverage.test.ts]

Note for 9.3, 9.9, 10.9 and 10.12: a State / Tier A row mixes CM, Governor, MLAs and others. Their own targets need the `institution` filter, so each body needs its own Institution.

## Dev Notes

### Definitions (the AC leaves these open)

- **Holder** = the Tenure the rest of the app shows for that Office today: `tenure-rules` (both ends inclusive, latest start wins). An older sourced Tenure does not cover an Office whose shown holder has no Source.
- **Sourced** = `sourceId` and `lastCheckedAt` both set: the rule `buildProvenance` (P1) uses; without both the page says "not available".
- **Vacant** = an open Vacancy over `[startsOn, endsOn)` that is itself sourced (CV-PRD Glossary: "confirmed by a Source"). An unsourced Vacancy stays a shortfall. A vacant Office leaves both sides of the ratio, so Coverage never passes 100%, even if a Tenure was not closed.
- **Positions** exclude Offices outside their existence window (Institution `establishedOn`/`abolishedOn`, Jurisdiction `validFrom`/`validTo`).
- **State** = the nearest STATE ancestor of the Position's Jurisdiction; null for India-wide Offices.
- `coverage` is the raw ratio, null when every Office is vacant or there is none. Never round it up to meet a target.
- Live on 2026-12-17: `lok-sabha` has 544 Positions, 543 seats and the Speaker. CV-FR-5 measures against the seat count, hence `seatsOnly` (`seatNo` set).

### Constraints

- Fact reads only in `lib/data`, through `loadSuppressions`/`withSuppression`; the contract test fails on an unclassified export. 13.1 makes this public, so suppression applies now.
- The output is bounded (Layers × Tiers × 37), so it has no pagination. Institutions are a filter, not a breakdown, because that list grows with Epics 9 to 11.
- No snapshot table, worker job, cache or public page: Story 13.1.

### References

- [Source: epics.md#Story 8.9, #Story 8.11 AC 4, #Story 8.13 AC 3, #Story 13.1]
- [Source: prds/prd-lok-tantra-2026-12-16/prd.md Glossary, CV-FR-5, CV-FR-17]
- [Source: architecture.md V2, D36]

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Completion Notes List

- `getCoverage()` reads every Position in one selective Prisma call and counts in memory; 147 ms for the 797 live Positions.
- Run read-only on the live database 2026-12-17: Union 3 of 7, Parliament 1 of 790 (the Speaker), Lok Sabha seats 0 of 543, Rajya Sabha seats 0 of 245, no Vacancies. Totals match a separate SQL count.
- The admin card links to the JSON, like System Diagnostics; the readable page is Story 13.1.
- 1020 backend tests and 195 frontend tests pass; typecheck, lint and boundaries clean.

### File List

New: `backend/src/lib/data/coverage.ts`, `backend/src/lib/data/__tests__/coverage.test.ts`

Modified: `backend/src/routes/admin.ts`, `backend/src/routes/__tests__/admin.test.ts`, `backend/src/lib/data/__tests__/suppression.contract.test.ts`, `frontend/src/app/admin/page.tsx`, `docs/api-reference.md`, `_bmad-output/implementation-artifacts/sprint-status.yaml`

### Change Log

- 2026-12-17: Story created.
- 2026-12-17: Implemented; status review.
- 2026-12-17: Code review: 4 patches applied; status done.
