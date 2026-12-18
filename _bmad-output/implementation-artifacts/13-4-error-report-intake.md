# Story 13.4: Error Report Intake

Status: done

## Story

As a reader, I want my error report to reach the reviewer reliably, so that it gets fixed.

**Implements:** CV-FR-19 (backend); D19; M17. The UI is Story 13.5; per-party counts and hand entry as a `ChangeProposal` are Story 13.6.

## Acceptance Criteria

1. Migration: `ChangeProposal` gains `kind` (`source | error_report | hand_entry`, default `source` for existing rows); error reports attach to a daily synthetic `UpdateRun` named `error-reports`.
2. Fact reference format `Entity.field#id` (P5), validated by Zod.
3. `POST /api/reports`: JSON only, rate class `report` (5/min/IP), honeypot (filled → 204, dropped), the 21st open report on one Fact → 409; no email or IP stored; status token stored hashed; `GET /api/reports/:token`.

## Sources

- epics.md Story 13.4 (line ~1675); CV-FR-19: "Report an error on any Fact without login: field, value, link, note; becomes a `ChangeProposal`; no email; private status link; report text never published; rate limit and per-Fact cap; volume per party visible to Kush."
- architecture.md D19: "`POST /api/reports`: Zod body, JSON content-type only, Redis rate-limit class `report` (5/min/IP), honeypot field, max 20 open reports per Fact. No email or IP stored; the status link uses a random token stored hashed. Each report is a held `ChangeProposal` (`kind: error_report`); the queue shows counts by the reported Person's party." D19 reports reuse the Review Queue from Story 5.3.
- architecture.md P5: `ChangeProposal` field paths and the policy table use the same `Entity.field` key.
- review-epics-part2-quality.md M17: `runId` is required (needs an `UpdateRun`), `sourceUrl`/`entityType` required, no Fact reference scheme, no test for the 21st report or the honeypot.

## Decisions

- **Fact reference:** reuse Story 8.6's `Entity.field#id` parser rules (`lib/data/suppression-admin.ts`: `REF`, `assertHideable`): Entity is one of `FACT_ENTITIES` (Prisma model names, P5), field a scalar column of that model or `*` (the whole row). Validated in the Zod body (`superRefine`), so a bad ref is the standard 400 envelope. The Fact must exist (one `findUnique` by id on the model's delegate), else 404: no junk refs in the queue, and 13.6 can resolve the reported Person.
- **Proposal shape:** `kind: "error_report"`, `source: "error-reports"`, `entityType` = the Fact entity (PascalCase, as in the ref), `entityId` = the Fact id, `matchKey` = the ref as given (the per-Fact cap counts by it), `op: "update"`, `before: null`, `after: { field, value, link, note }`, `sourceUrl` = the link or `""`, `status: "NEEDS_REVIEW"`, `failedChecks: ["error_report"]` (non-empty: it shows in the Review Queue list, never as a held-run row), `reportTokenHash` = sha256 hex of the token.
- **Synthetic run:** one `UpdateRun` per IST day, id `error-reports-YYYY-MM-DD`, `source: "error-reports"`, `trigger: "report"`, `status: "running"` (it collects all day; no adapter has that id, so the stale-run sweep in `run.ts` never touches it). Created by `upsert` inside the report transaction.
- **Cap:** the count of `NEEDS_REVIEW` reports with the same `matchKey`, under `pg_advisory_xact_lock(hashtext(ref))`, so two parallel reports cannot both be the 20th. 21st → 409.
- **Token:** 32 random bytes, base64url (43 chars), returned once in the 201 body; only its sha256 is stored (`reportTokenHash`, unique). `GET /api/reports/:token` returns `{ ref, status: open | accepted | rejected, createdAt }`, never the report text.
- **Privacy:** no email field exists; the IP is only the rate-limit key in Redis (60 s window) and is not written to the DB, the audit log or the proposal. No `auditEvent` for a public report (it stores `ipAddress`).
- **Honeypot:** body field `website`; a `preValidation` hook answers 204 and stores nothing when it is non-empty.
- **Review Queue:** an error report changes no data by itself. Approving it marks it `APPROVED` ("accepted", the fix goes in through hand entry, 13.6) without the applier; edits on approve, Pick and Undo are refused (400/422). `openReviewCount` (the expansion pause, Story 8.8) leaves reports out, so a burst of reports cannot pause the feeds; the 7-day stale alert still counts them.
- **Rate class:** `report` (5/min) for `/api/reports` exactly; `GET /api/reports/:token` stays in `api` (200/min).

## Tasks / Subtasks

- [x] Migration `error_report_intake`: `kind TEXT NOT NULL DEFAULT 'source'`, `reportTokenHash TEXT` + unique index (AC 1)
- [x] `lib/updater/report.ts`: `fileReport`, `reportStatus`, errors (AC 1–3)
- [x] `routes/reports.ts` + registration in `app.ts`, `report` class in `route-class.ts` (AC 2, 3)
- [x] Review Queue: approve/undo/pick for `error_report`, `kind` in the list select, `openReviewCount` without reports
- [x] Tests: service (fake Prisma), routes (`rateLimit: false`), 6th POST → 429 (`"memory"`), migration on a throwaway Postgres
- [x] docs/api-reference.md

### Review Findings (2026-12-18)

- [x] [Review][Patch] The cap counted the reference text, so the whole-row spellings (`name`, `title`, `id`, `*`) each had their own 20: lock and count on the normalised key `Entity.<hidden field>#id` (stored as `matchKey`) [report.ts] (edge)
- [x] [Review][Patch] A row hidden whole (Suppression `*`) answered 201 while a missing one answered 404: a hidden row now answers 404; the existence check runs inside the transaction [report.ts] (blind+edge)
- [x] [Review][Patch] No ceiling across Facts: at most 500 reports per IST day, then 503 until the day turns [report.ts, reports.ts] (blind)
- [x] [Review][Patch] The day's first two reports on different Facts could race on the run insert (P2002, 500): the run upsert runs before the transaction and a P2002 is ignored [report.ts] (blind+edge)
- [x] [Review][Patch] Fastify's access log paired the request (and the status token in the GET URL) with the reader's IP: both routes log at `warn` only. Nginx still keeps an access log on the VM (outside the app) [reports.ts] (blind+edge)
- [x] [Review][Patch] The cap count had no index: `@@index([kind, matchKey, status])`, in this story's migration (not deployed yet) [schema.prisma, migration] (blind)
- [ ] [Review][Defer] An accepted report drops out of every admin view, so nothing lists the fixes to enter: Story 13.6 (hand entry) gives it a list (edge)
- [ ] [Review][Defer] Review Queue card for a report: Edit always fails, "Approve" reads as applying data, empty source link, entity filter is lowercase only: Stories 13.5/13.6 (edge)
- [ ] [Review][Defer] `entityType` is PascalCase on reports, lowercase on feed proposals: 13.6's per-party counts must use both (edge)

Dismissed: a query string skipping the `report` rate class (the class is taken from `routeOptions.url` or the path without `?`); a run or batch approve applying a report (bulk approve needs empty `failedChecks`, and `applierFor("Person")` has no applier); the daily run left `running` (stale-run sweeps and source guards are per adapter id; no adapter is `error-reports`).

## Dev Notes

- Route rules (CLAUDE.md): Zod on body and params, central error envelope, `req.ip` only through the rate limiter, tests via `buildApp({ rateLimit: false })`.
- `ChangeProposal` (schema.prisma ~1170): `runId`, `source`, `entityType`, `matchKey`, `after`, `status`, `sourceUrl` required. Story 5.7 adds `aiPending`/`aiGenerated` on another branch: this migration touches only `kind` and `reportTokenHash`.
- Review Queue (Story 5.3): `lib/updater/review.ts`, `routes/admin-updates.ts`; `OPEN`/`HELD_ROW` in `spot-check.ts`. The list shows `OPEN` rows with non-empty `failedChecks` or not in a held run.
- Hand entry (Story 9.2) is an import adapter (`adapters/hand-entry.ts`), its proposals keep `kind: source`; 13.6 sets `hand_entry`.
- Tests: `lib/updater/__tests__/fake-prisma.ts` (in-memory Prisma with rollback); route tests mock the lib module (see `admin-updates.test.ts`).

## Dev Agent Record

### Agent Model Used

claude-opus-5-5

### Completion Notes List

- Migration `20261218180000_error_report_intake` adds only `ChangeProposal.kind` (`TEXT NOT NULL DEFAULT 'source'`, so existing rows are `source`) and `reportTokenHash` (unique). Generated with `prisma migrate diff` against a throwaway Postgres 16 after `migrate deploy` of the 14 existing migrations (`migrate dev` refuses a non-interactive shell); re-diff after applying it is empty. Does not drop or rewrite data: no backup needed, but `migrate deploy` must run before the new image serves.
- Real-DB check on the throwaway Postgres: 25 parallel reports on one Fact gave exactly 20 filed and 5 `ReportCapReached` (advisory lock holds); one `error-reports-YYYY-MM-DD` run (`upsert` race-free); `openReviewCount` 0 with 20 open reports, Review Queue list total 20; approve marks `APPROVED` without the applier.
- Fact reference validation reuses Story 8.6's `parseFactRef` (no new `lib/data` export, so the suppression contract test is unchanged).
- Tests: `lib/updater/__tests__/report.test.ts` (20), `routes/__tests__/reports.test.ts` (15, incl. the 6th POST → 429 on the `"memory"` limiter and the status page staying in `api`), 3 new `route-class` rows. Full backend suite: 1305 passed, 27 skipped (91 files passed, 5 skipped); `typecheck -w backend` clean. `shared/` untouched (wire types for 13.5 come with the UI).
- Not in scope: the UI (13.5), per-party counts and `kind: hand_entry` on hand entries (13.6). The Review Queue screen shows reports through the existing list (with `kind` now in the payload); no admin UI change was made.

### File List

- backend/prisma/schema.prisma
- backend/prisma/migrations/20261218180000_error_report_intake/migration.sql
- backend/src/lib/updater/report.ts (new)
- backend/src/routes/reports.ts (new)
- backend/src/app.ts
- backend/src/lib/security/route-class.ts
- backend/src/lib/updater/review.ts
- backend/src/lib/updater/__tests__/fake-prisma.ts
- backend/src/lib/updater/__tests__/report.test.ts (new)
- backend/src/routes/__tests__/reports.test.ts (new)
- backend/src/lib/security/__tests__/route-class.test.ts
- docs/api-reference.md
- 2026-12-18: Code review: 6 patches applied, 3 deferred to 13.5/13.6, 3 dismissed. Status → done.
