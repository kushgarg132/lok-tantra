# Story 9.11: Office Page

Status: review

## Story

As Aman,
I want a page per Office,
so that I see what it does and who has held it.

Implements: CV-FR-2, CV-FR-8 (D26 `GET /api/views/office/:id`, D29 `/o/[id]`, V6 `historyFrom`).

## Acceptance Criteria

1. `GET /api/views/office/:id` and `/o/[id]`: powers, Constitutional Citation, current holder or "Vacant since {date}", past holders with provenance.
2. Dates before `historyFrom` show "no record before {year}".
3. Behind `COVERAGE_PUBLIC`; suppression test extended.

## What the data holds (schema, 2026-12-20)

- `Position`: `title`, `constitutionalBasis` (set from `office-catalogue.json` by `seed-offices.ts`, e.g. "Art. 52-62"), `powerStatements` (default `[]`: no seed writes it on a Position), `appointedBy`, `removableBy`, `historyFrom` (year, V6), `multiHolder` (Story 9.4), `layer`, `tier`, `seatNo` (seats, Story 8.3), `vacancies`.
- `Institution`: `constitutionalBasis` and `powerStatements` (Story 2.3, `prisma/data/office-powers.ts`, keyed by Institution slug). This is where the powers live today.
- `Tenure` (provenance: `source`, `sourceUpdatedAt`, `lastCheckedAt`, `sourceUrl`) and `Portfolio` (Story 9.4 ministries, Story 9.7 a Secretary's department).

## Decisions

- **D-1 Powers and citation: the Office's own, else its Institution's.** No Position has power statements today, so the page shows the Institution's under "Powers of the {Institution}" (`powersOf: "institution"`), and "Powers" when an Office gets its own. The citation is `Position.constitutionalBasis`, else the Institution's; "Not in the Constitution" when neither has one. A field an admin hid on the Office is not filled from its Institution: the hide wins.
- **D-2 Vacant only from an open `Vacancy` row,** as for seats in Story 8.15. No current holder and no Vacancy row reads "not available", never "Vacant since" the last holder's end date (a feed may lag, and Wikidata often does).
- **D-3 Current = started by today and not yet ended** (`startDate <= now`, `endDate` null or after now); past = ended by today. A future start is in neither list. Every current holder of a multi-holder Office is listed (judges of a court, Union Secretaries, Cabinet Ministers), with their open portfolios.
- **D-4 Past holders capped at 200** (`PAST_LIMIT`), latest first, with `pastTruncated` and a line saying so: a court's judges since 1950 will run to thousands. The view is not paginated (as the other coverage views); paging past holders is left until an Office needs it.
- **D-5 Freshness as on the Person page:** a current holder not confirmed in time is flagged "may be outdated"; a District holder past 180 days drops out (and the Office reads "not available"); an ended term never goes stale. An open Vacancy row goes stale the same way.
- **D-6 History start:** "No record before {year}." under the past holders when `historyFrom` is set; when it is null the page says the start year is not recorded yet, rather than implying a complete list.
- **D-7 Seats are Offices too.** The Person page links every term, seats included, so `/o/<seat id>` shows a constituency's members (the Lok Sabha history of Story 8.12). Our Rajya Sabha seat number is stripped from the title (Story 8.3). A seat whose constituency is hidden is not found (as on the place page); a non-seat Office with a hidden Jurisdiction just loses the place line.
- **D-8 Ids:** the URL is the Position id (`[A-Za-z0-9_-]{1,64}`, cuids in practice), no slug. No migration.

## Tasks / Subtasks

- [x] T1 `shared/src/types/views/office.ts` (`OfficeView`, `OfficeHolder`) (AC 1)
- [x] T2 `getOfficeView` in `backend/src/lib/data/office.ts` with `withSuppression()` on Position, Institution, Jurisdiction, Tenure and Person (AC 1, 2, 3)
- [x] T3 `GET /api/views/office/:id` (`routes/views/office.ts`, `onRequest: requireCoveragePublic`, Zod params), registered in `routes/views/index.ts` (AC 1, 3)
- [x] T4 Suppression contract: `office.getOfficeView` classified (visible `v-pos`, hidden `h-pos`), the view in the route walk, the hidden basis not filled from the Institution (AC 3)
- [x] T5 `/o/[id]` page through `coverageGet`, `notFound()` on null, `noindex` while the flag is off; `OfficeTemplate`; strings `office.*` in `messages/en.json` (AC 1, 2, 3). `/o` was already in `COVERAGE_PAGES`.
- [x] T6 Person page: `PersonTenure.positionId`; each Office title links to `/o/<positionId>`
- [x] T7 Tests: `routes/__tests__/office-view.test.ts` (reader + route, flag off/on), `components/coverage/__tests__/office-template.test.tsx`, `app/o/[id]/__tests__/page.test.ts`, person template link

## Dev Notes

- Reuse: `buildProvenance`, `freshness`, `personSlug`, `parseStatements` (Story 2.3), `basisLabel` (power-explorer `profile-model.ts`, pure), `ProvenanceLine`, `StaleFlag`, `BetaBadge`, `formatDate`. Article chips link to `/constitution?article=N` as the citation panel does.
- `profiles.getOfficeProfile` (Power Explorer sheet) answers "who held it on a date" for one holder; the Office page lists all terms, so it is a new reader rather than a change to that one.
- `Portfolio` is not a suppressible Fact entity (not in `FACT_ENTITIES`); portfolios show only under a visible Tenure.
- Caching: `coverageGet` revalidates with `FACT_REVALIDATE`, as the Person and place pages.

### References

- `_bmad-output/planning-artifacts/epics.md`, Story 9.11; `architecture.md` D26, D27, D29, D30, V6.
- Stories 8.14 (Person page, flag), 8.15 (place page, vacancy rule), 9.1 (catalogue), 9.4 (portfolios, multi-holder).

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- Backend: 105 files passed, 5 skipped; 1596 tests passed, 27 skipped (11 new in `office-view.test.ts`, 2 new in the contract test); typecheck clean (backend and frontend); `check:boundaries` clean.
- Frontend: 37 files, 302 tests passed.

### Completion Notes List

- Not checked in a browser (no DB in this worktree): layout, dark mode, axe, production data.
- **No row has `historyFrom` yet**: Story 8.3 left it null, 8.12 moved setting it to Story 10.8, and `seed-offices.ts` never writes it. So every Office shows "Our records of earlier holders have no start year yet." until someone sets it; AC 2's "No record before {year}" is built and tested but shows on no live Office. Setting it per catalogue Office (e.g. a `historyFrom` per entry in `office-catalogue.json`) needs a source per Office and was left out.
- Powers come from the Institution for every Office today (D-1). Offices sharing an Institution (all High Court judges, all Union Secretaries) show the same powers.
- `pastTruncated` counts after hides only approximately: the cap applies before hidden terms are dropped.

### File List

New: `shared/src/types/views/office.ts`, `backend/src/lib/data/office.ts`, `backend/src/routes/views/office.ts`, `backend/src/routes/__tests__/office-view.test.ts`, `frontend/src/app/o/[id]/{page,not-found}.tsx`, `frontend/src/app/o/[id]/__tests__/page.test.ts`, `frontend/src/components/coverage/OfficeTemplate.tsx`, `frontend/src/components/coverage/__tests__/office-template.test.tsx`

Modified: `backend/src/routes/views/index.ts`, `backend/src/lib/data/person.ts`, `backend/src/lib/data/__tests__/suppression.contract.test.ts`, `shared/src/types/views/person.ts`, `frontend/src/components/coverage/PersonTemplate.tsx`, `frontend/src/components/coverage/__tests__/person-template.test.tsx`, `frontend/messages/en.json`, `_bmad-output/implementation-artifacts/sprint-status.yaml`

## Change Log

- 2026-12-20: Implemented; status review.
