# Story 10.1: Election Model and Existing Election Data

Status: review

## Story

As Kush,
I want elections modelled per State without breaking today's election pages,
so that results can be tracked safely.

Implements: V1; M10, M11.

## Acceptance Criteria

1. A verified backup (8.1) is taken first. Migration: `Election` gains `jurisdictionId`, `status` (`scheduled | counting | declared`) and `kind` (`general | bye`); uniqueness becomes `(jurisdictionId, year, type, kind)`.
2. Backfill: existing Lok Sabha rows → `IN`, `general`, `declared`; State rows derived from `StateAssemblyElection` → that State's Jurisdiction.
3. `ElectionResult`, `ElectionSummary`, `PartyElectionResult`, `StateElectionResult` and `StateAssemblyElection` stay unchanged; `routes/elections.ts`, `lib/data/elections.ts` and the Elections hub keep working (existing tests green).
4. ADMIN action to set an Election's `status`, writing `auditEvent`.
5. Rollback note in the migration folder.

## State before the story (code, 2026-12-20)

- `Election(id, year, type String, startDate?, endDate?, totalSeats, turnout?)`, unique `(year, type)`, referenced only by `ElectionCandidate`. No code, seed or adapter writes `Election` rows (grep for `election.create|upsert` is empty); readers are `profiles.ts` and `representatives.indexer.ts` through `ElectionCandidate`, selecting `year`/`type` only. Live rows are therefore expected to be zero; the migration is written for N rows anyway.
- `StateAssemblyElection(state String, year, totalSeats, winner..., turnout)`, unique `(state, year)`, 19 rows seeded by `prisma/seed.ts`; `state` is the State's English name, equal to `StateUT.name` (e.g. "Jammu & Kashmir", "Delhi").
- State Jurisdictions (`IN-xx`) are seeded by `prisma/seed-jurisdictions.ts` (Story 8.3), which links `StateUT.jurisdictionId`; the Jurisdiction `name` equals `StateUT.name` (`prisma/data/eci/states-uts.json`).
- The type string elsewhere is `"lok_sabha" | "assembly"` (`StateElectionResult.type` comment).

## Decisions

- **D-1 Type string.** State rows get `type = 'assembly'`, the value the schema already uses for State elections; Lok Sabha stays `'lok_sabha'`. `type` stays a String (no enum): `ElectionSummary` and friends use the same strings.
- **D-2 Mapping a `StateAssemblyElection` to its State.** `StateUT.name = state` → `StateUT.jurisdictionId`, else the `STATE` Jurisdiction whose `name` equals `state` (a scalar subquery: two such Jurisdictions raise an error rather than a pick). No fuzzy matching.
- **D-3 Unmappable rows fail the migration (safer than leaving the column nullable).** The migration raises with the offending rows listed when: an existing `Election` has a `type` other than `lok_sabha`; Elections exist but Jurisdiction `IN` does not; a `StateAssemblyElection` row has no State Jurisdiction. Nothing is dropped and the columns end `NOT NULL`, so D35 never meets an Election without a Jurisdiction. A fresh DB (CI: `migrate deploy` on an empty DB) has no rows, so it passes.
- **D-4 Defaults.** `kind` defaults to `general`, `status` to `scheduled` (a new row is an upcoming election until the admin moves it). Backfilled rows are `declared` (they are past elections).
- **D-5 Ids of the backfilled State rows.** `'sae_' || md5(StateAssemblyElection.id)`: Prisma's `cuid()` is client-side; the id is stable for one source row.
- **D-6 Seed parity.** `seed-jurisdictions.ts` upserts the same `assembly` Elections from `StateAssemblyElection` (key `(jurisdictionId, year, 'assembly', 'general')`, status only on create), so a fresh DB matches prod after `db:seed:all` and new `StateAssemblyElection` rows get their Election on the next seed run.
- **D-7 Admin action.** `PATCH /api/admin/elections/:id/status` `{ status }` (ADMIN guard of `adminRoutes`, Zod body, JSON content type required: 415 otherwise, as the other admin writers). Audit `election.status`, resource `Election`, payload `{ from, to }`; an unknown id is a 404 audited as `failure`. Any transition is allowed (the owner corrects a mistake by setting it back); the audit row records it. A paginated `GET /api/admin/elections` (id, Jurisdiction code, year, type, kind, status) is there so the owner can find an id; no admin screen in this story.
- **D-8 Not a suppressible Fact.** `Election` is not in `FACT_ENTITIES`; the two new `lib/data/elections.ts` exports are classified in `suppression.contract.test.ts` as an ADMIN reader and a writer.
- **D-9 Bye-elections.** The epic's key `(jurisdictionId, year, type, kind)` allows one bye per Jurisdiction, year and type. A bye is expected to sit on the AC/PC Jurisdiction (Story 10.2), so two byes in one State in a year do not collide; two byes in the same seat in one year would. Raise in Story 10.7 if it matters.

## Tasks / Subtasks

- [x] T1 Schema: enums `ElectionStatus`, `ElectionKind`; `Election.jurisdictionId` (FK Restrict), `kind`, `status`; unique `(jurisdictionId, year, type, kind)`; `Jurisdiction.elections` back-relation (AC 1).
- [x] T2 Hand-written migration `20261221020100_election_model`, in one explicit transaction: enums, nullable columns, backfill in a `DO` block (D-2, D-3, D-5), drop `Election_year_type_key`, `NOT NULL` + defaults, new unique index, FK. Final DDL checked against `prisma migrate diff --from-schema-datamodel <old> --to-schema-datamodel <new> --script` (same enums, index, FK, defaults) (AC 1, 2).
- [x] T3 `ROLLBACK.md` in the migration folder (AC 5).
- [x] T4 Admin route `backend/src/routes/admin-elections.ts` + `listElections` / `setElectionStatus` in `lib/data/elections.ts`; registered in `admin.ts` (AC 4).
- [x] T5 Tests: `routes/__tests__/admin-elections.test.ts` (guard 401/403, 415, list bounds, status set + audit, 404 audited, bad body 400); existing election tests unchanged and green (AC 3).
- [x] T6 Seed parity in `seed-jurisdictions.ts` (D-6).

### Deploy steps (owner)

1. `backend/scripts/backup-db.sh pre-10-1` (AC 1: verified backup first).
2. Recommended rehearsal: restore that dump into a scratch DB and run `npx prisma migrate deploy` against it; expect one `assembly` Election per `StateAssemblyElection` row (19 in the seed) and every Election with a Jurisdiction.
3. Direct deploy from `/home/ubuntu/deploys/lok-tantra` as in the host `CLAUDE.md` (build backend + worker, `prisma migrate deploy`, `up -d`).
4. Check: `SELECT type, kind, status, count(*) FROM "Election" GROUP BY 1,2,3;` and the Elections hub page; `GET /api/admin/elections` as ADMIN.

## Dev Notes

- No DB was available to the dev agent: the migration SQL was not executed. `prisma validate` and `prisma generate` pass; the end-state DDL matches Prisma's own diff. The backfill (`DO` block) is the untested part: run the rehearsal in step 2 before prod.
- The migration wraps itself in `BEGIN ... COMMIT` (Prisma does not add one), so a `RAISE` leaves the DB unchanged; `ROLLBACK.md` covers the re-run.
- Readers of `Election` (`profiles.ts`, `representatives.indexer.ts`) select `year`/`type` through `ElectionCandidate`; unaffected.

### References

- Epic: `_bmad-output/planning-artifacts/epics.md`, Epic 10 and Story 10.1.
- Architecture: `_bmad-output/planning-artifacts/architecture.md`, V1, D35, II-6.4.
- Story 8.1 (migrations, backups), 8.3 (Jurisdictions, `seed-jurisdictions.ts`), 8.6 (admin writer + audit pattern).

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- `npx prisma validate` (with a dummy `DATABASE_URL`), `npx prisma generate`: ok.
- Backend: 1596 passed, 27 skipped (105 files passed, 5 skipped); `admin-elections.test.ts` 10 tests; `elections.test.ts` 8, `views-elections.test.ts` 4, `suppression.contract.test.ts` 119 green.
- Typecheck clean (backend and frontend).

### Completion Notes List

- AC 1, 2, 5 as decided above (D-1 to D-5); AC 1's backup is a deploy step for the owner.
- AC 3: none of the five result tables, `routes/elections.ts` or the existing readers in `lib/data/elections.ts` changed; their tests pass unchanged.
- AC 4: D-7. No admin screen (not asked); the API is enough for D35 and the owner.

### File List

- backend/prisma/schema.prisma
- backend/prisma/migrations/20261221020100_election_model/migration.sql (new)
- backend/prisma/migrations/20261221020100_election_model/ROLLBACK.md (new)
- backend/prisma/seed-jurisdictions.ts
- backend/src/lib/data/elections.ts
- backend/src/routes/admin-elections.ts (new)
- backend/src/routes/admin.ts
- backend/src/routes/__tests__/admin-elections.test.ts (new)
- backend/src/lib/data/__tests__/suppression.contract.test.ts
- _bmad-output/implementation-artifacts/sprint-status.yaml
