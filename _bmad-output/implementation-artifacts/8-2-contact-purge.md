# Story 8.2: Contact Purge

Status: done

## Story

As Kush,
I want no personal contact data stored,
so that LokTantra holds only public-role data.

## Acceptance Criteria

(From `_bmad-output/planning-artifacts/epics.md`, Part II, Story 8.2. Implements D18, CV-NFR-9.)

1. A verified backup (Story 8.1, `backend/scripts/backup-db.sh`) is taken first.
2. Every reader of `Person.contact` is migrated or removed: `routes/representatives.ts`, `services/discovery.service.ts`, the fake-Prisma test helpers, and any other hit of `grep -rn "contact" backend/src frontend/src shared/src` on Person data.
3. Migration `<ts>_drop_person_contact` drops the column; seeds no longer write it; the Definition of Done passes (lint, `tsc` and tests green in both workspaces; schema change ships as a migration).

## Tasks / Subtasks

- [x] Task 0: Precondition (AC: #1)
  - [x] Confirm Story 8.1 is done: `backend/prisma/migrations/0_init` exists and is marked applied on the live DB. If not, stop; this story cannot ship without it (D13).
  - [x] Before the deploy step (Task 6), run `backend/scripts/backup-db.sh` in the deploy clone and confirm it printed a successful `pg_restore --list` check.
- [x] Task 1: Backend readers (AC: #2)
  - [x] `backend/src/routes/representatives.ts` line 109: delete the `contact: (p.contact as Record<string, string>) ?? {},` line from the `/representatives/discover` DTO map.
  - [x] `backend/src/lib/services/discovery.service.ts` line 109 (`getRepresentativeProfile`): delete `contact: person.contact as Record<string, string> || {},`. The `...person` spread above it no longer carries `contact` once the column is gone.
  - [x] Leave `GET /representatives?id=` alone (`routes/representatives.ts` ~line 39): it uses `include` and spreads the whole row, so it leaked `contact` until now and stops after the column is dropped. No code change, but cover it in a test (Task 5).
- [x] Task 2: Shared and frontend types (AC: #2)
  - [x] `shared/src/types/index.ts`: remove `contact: ContactInfo;` from `Representative` (line 46) and delete the `ContactInfo` interface (line 50 onward). `grep -rn ContactInfo` shows no other user.
  - [x] `frontend/src/components/representatives/RepresentativeDiscovery.tsx`: remove `contact: Record<string, string>;` from `RepDTO` (line 20) and the whole "Contact / Contact Information" block (lines ~339-355: email, phone, address rows with "Email not available"). Remove `ContactRow` (line ~388) if nothing else uses it (`grep -n ContactRow` first). Remove now-unused imports/icons. Keep the Social Links block (it reads `socialLinks`, a different, public field; do not touch it here).
  - [x] Update the page intro copy at line ~235 ("see their full profile, contact information, and performance metrics") to drop "contact information".
- [x] Task 3: Schema and migration (AC: #3)
  - [x] `backend/prisma/schema.prisma` line 373: delete `contact Json?` from `model Person`.
  - [x] Generate the migration without applying it to prod: `cd backend && npx prisma migrate dev --create-only --name drop_person_contact` against a local/scratch database (not the live `loktantra` DB). Expected SQL is exactly `ALTER TABLE "Person" DROP COLUMN "contact";`. Check the generated folder is named `<ts>_drop_person_contact` and contains nothing else.
  - [x] Verify: `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --exit-code` (needs a shadow DB URL) reports no drift.
- [x] Task 4: Seeds (AC: #3)
  - [x] `backend/prisma/seed.ts`: remove `contact: {...}` from every entry of the people array (lines 86-95: Murmu, Dhankhar, Modi, Gandhi, Yadav, Banerjee, Stalin, Khanna, Birla, Kumar) and the `contact: p.contact,` line in the `prisma.person.create` call (line ~111). If the array has an inline type annotation naming `contact`, remove it. Note the Modi and Gandhi entries hold email/phone/address values: delete them, do not move them elsewhere. Line 321 ("first point of judicial contact") is an unrelated description string; leave it.
  - [x] `backend/prisma/seed-political.ts` line 107: remove `contact: {},`.
  - [x] `grep -rn "contact" backend/prisma/*.ts backend/prisma/data` must show only the unrelated line 321 hit.
- [x] Task 5: Tests (AC: #2, #3)
  - [x] `backend/src/routes/__tests__/representatives.test.ts`: drop `contact: null` from the `person` fixture (line 130) and `contact: {}` from the two expected DTOs (lines 139-140). Add one assertion that the discover DTO has no `contact` key, e.g. `expect(res.json().data[0]).not.toHaveProperty("contact")`.
  - [x] Add a test for `GET /api/representatives/:id` and/or `?id=` asserting the response has no `contact` key (mocked rows will not have it either; the point is the mapper must not re-add it: assert `profile` mock result passes through without a `contact: {}` default).
  - [x] No fake-Prisma helper references `contact` (`backend/src/routes/__tests__/helpers.ts` and the `lib/data/__tests__` fixtures were grepped: zero hits). Re-run the grep to confirm nothing was added since.
- [x] Task 6: Docs and deploy path (AC: #1, #3)
  - [x] `docs/database-schema.md` line 90: change "Carries contact, profile JSON, criminal cases, and declared assets" to drop "contact".
  - [x] `docs/api-reference.md`: grep for `contact` in representative response shapes and remove if present (grep of `docs/` found only `database-schema.md`, so likely nothing).
  - [x] Deploy note in the story's Dev Agent Record (see Deploy below); do not edit `docs/deployment.md` here (Story 8.1 owns it).
- [x] Task 7: Verify (AC: #3)
  - [x] `grep -rn "contact" backend/src frontend/src shared/src backend/prisma` returns only unrelated hits (`curriculum.ts` RTI text, `DistrictAdminPanel.tsx` "First contact", `seed.ts` line 321).
  - [x] `npm test -w backend` and `npm test -w frontend` green.
  - [x] `npm run typecheck -w backend && npm run typecheck -w frontend && npx tsc --noEmit -p shared` green (run `npm run db:generate -w backend` first so the Prisma client drops `contact`).
  - [x] `npm run lint -w frontend`, `npm run check:boundaries -w frontend`, and `npm run build -w frontend` green (vitest and tsc alone do not prove the Next build).

## Dev Notes

### Current state: every consumer of `Person.contact` (exhaustive grep)

`grep -rn "contact"` over `backend/src`, `backend/scripts`, `backend/prisma`, `frontend/src`, `shared/src`, `docs`:

| File | Line(s) | Kind | Action |
|---|---|---|---|
| `backend/prisma/schema.prisma` | 373 | field `contact Json?` on `Person` (nullable JSON, shape `{email,phone,address,website,twitter}` by convention only) | delete; migration drops column |
| `backend/src/routes/representatives.ts` | 109 | reader, `/representatives/discover` DTO | remove line |
| `backend/src/lib/services/discovery.service.ts` | 109 | reader, `getRepresentativeProfile` (used by `GET /representatives/:id`) | remove line |
| `backend/src/routes/__tests__/representatives.test.ts` | 130, 139, 140 | test fixtures/expectations | remove, add no-`contact` assertion |
| `backend/prisma/seed.ts` | 86-95, 111 | writer (10 people; Modi/Gandhi carry real-looking email/phone/address) | remove |
| `backend/prisma/seed-political.ts` | 107 | writer (`contact: {}`) | remove |
| `shared/src/types/index.ts` | 46, 50+ | `Representative.contact`, `ContactInfo` interface | remove both |
| `frontend/src/components/representatives/RepresentativeDiscovery.tsx` | 20, 235, 339-355, 388 | `RepDTO.contact`, intro copy, Contact Information UI, `ContactRow` | remove |
| `docs/database-schema.md` | 90 | prose | edit |

Not consumers (ignore): `shared/src/data/learn/curriculum.ts:879` (RTI text), `frontend/src/components/bureaucracy/DistrictAdminPanel.tsx:12` ("First contact"), `backend/prisma/seed.ts:321` (description string).

Implicit consumers (no code change, behaviour changes):
- `GET /api/representatives?id=<id>` (`routes/representatives.ts` ~39-48) uses `include: { party }` and returns `{ ...person }`, so it currently exposes `contact`. It stops once the column is gone.
- `GET /api/representatives/:id` goes through `getRepresentativeProfile`, which spreads `...person` (same effect).
- The list route uses an explicit `listSelect` that never included `contact`; search indexer (`lib/search/indexers/representatives.indexer.ts`), `lib/data/*`, graph/Neo4j sync and the Ask pipeline do not read it.
- No fake-Prisma helper in `backend/src/routes/__tests__/helpers.ts` or `lib/data/__tests__` mentions `contact`; the only test hits are in `representatives.test.ts`.

### What to preserve
- `socialLinks`, `profile`, `assets`, `criminalCases` JSON fields and their UI/readers are untouched. Social links are public-role data and stay.
- The discover DTO shape otherwise unchanged (`id, name, designation, party, partyColor, constituency, state, level, chamber, profile`), so the frontend keeps working.
- DOB stays only from official profiles with provenance (D18): this story adds no DOB; do not touch `profile`.
- No data migration or archive of the dropped values: the point is deletion (CV-NFR-9). The backup taken in Task 0 is the only copy; Kush decides its retention.
- Do not run `prisma db push`: this is the first real migration after the 8.1 baseline (D13).

### Architecture and rules
- D18: a migration drops `Person.contact`; seeds are cleaned. D13: schema changes only as migrations, backup first for destructive ones. Project `CLAUDE.md`: API error envelope, `select` over `include`, tests under `__tests__`.
- Migration folder name: `<ts>_drop_person_contact` (architecture file tree lists exactly this).

### Testing
- Backend: vitest (`npm test -w backend`), route tests use `app.inject` via `testApp()` from `routes/__tests__/helpers`, Prisma mocked with `vi.mock("@/lib/db")`.
- Frontend: `npm test -w frontend`; `npm run lint`, `check:boundaries`, and `npm run build -w frontend`.
- Types: `npm run typecheck -w backend`, `-w frontend`, `npx tsc --noEmit -p shared`. Regenerate the client first (`npm run db:generate -w backend`), otherwise stale `contact` types hide errors.
- CI (after 8.1) applies migrations on an empty DB with `prisma migrate deploy` and diffs against `schema.prisma`; the new migration must pass that.

### Project Structure Notes
- Backend under `backend/src/`, Prisma under `backend/prisma/`, frontend under `frontend/src/`, shared under `shared/src/` (Part II path note). New migration lands at `backend/prisma/migrations/<ts>_drop_person_contact/migration.sql`.
- No new files other than the migration.

### Deploy (manual, after merge; Kush's VM)
In `/home/ubuntu/deploys/lok-tantra` (Direct mode, commit subject ends `[skip ci]`):
1. `git pull --ff-only`
2. `backend/scripts/backup-db.sh` (must succeed and verify with `pg_restore --list`; the column data is unrecoverable otherwise).
3. `cd backend && npx prisma migrate deploy` (applies only `<ts>_drop_person_contact`; with the old image still running, readers selecting `contact` would break, so do this immediately before step 4. The old code reads `contact` via `include`, which Prisma issues as explicit column selects: expect a brief window of 500s on `/representatives` between steps 3 and 4. Keep the gap short, or run steps 3 and 4 back to back).
4. `export GIT_SHA=$(git rev-parse HEAD) && docker compose -f docker-compose.vm.yml build backend worker && docker compose -f docker-compose.vm.yml up -d backend worker`
5. Verify: `curl https://loktantra.161.118.167.148.nip.io/api/health`, `curl '.../api/representatives/discover?state=UP'` has no `contact` key, and `psql` `\d "Person"` shows no `contact` column.
Vercel frontend builds on push; its build must pass before relying on the UI change.

### References
- [Source: _bmad-output/planning-artifacts/epics.md#Story 8.2 and Part II intro (Definition of Done, path note)]
- [Source: _bmad-output/planning-artifacts/architecture.md Part II, D18, D13, decision order step 1]
- [Source: _bmad-output/planning-artifacts/prds/prd-lok-tantra-2026-12-16/prd.md, CV-NFR-9]
- [Source: _bmad-output/implementation-artifacts/8-1-migrations-baseline-ci-and-pre-migration-backups.md (baseline, backup script, CI)]

### Review Findings

Code review 2026-12-16. 1 patch, 1 defer, rest dismissed.

- [x] [Review][Patch] Unrelated `migration_lock.toml` rewrite (comment + trailing newline) reverted [backend/prisma/migrations/migration_lock.toml]
- [x] [Review][Defer] Copies of the old contact values remain in git history and pre-8.2 dumps in `~/backups/loktantra/` — deferred, retention is Kush's call (Dev Notes)
- Dismissed: "no `/:id`/`?id=` no-contact test" (both tests assert the body with exact `toEqual`, which fails on any `contact` key); Task 0 backup is done (`loktantra-20261216-185138-pre-8-2-8-3.dump`, before the migration ran on the VM); Neo4j/ES/scripts never copied `contact` (grep).

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5

### Debug Log References

Migration generated and verified on a throwaway postgres:16 (0_init, then drop_person_contact, `migrate diff` exit 0). Live DB untouched; Task 0 backup and deploy are manual steps for Kush (see Deploy above).

### Completion Notes List

- Migration `20261216184156_drop_person_contact`: `ALTER TABLE "Person" DROP COLUMN "contact";` only.
- Removed readers (representatives discover DTO, getRepresentativeProfile), shared `ContactInfo`/`Representative.contact`, frontend contact block + `ContactRow`, seed values, docs line.
- Added no-`contact` assertion on the discover test. Results: backend 709 passed / 8 skipped, frontend 161 passed, typecheck both clean, lint 0 errors, boundaries and build OK.
- Task 0 / deploy backup is unticked-by-nature: performed at deploy time, not in this worktree.

### File List

backend/prisma/schema.prisma, backend/prisma/seed.ts, backend/prisma/seed-political.ts, backend/prisma/migrations/20261216184156_drop_person_contact/migration.sql, backend/src/routes/representatives.ts, backend/src/lib/services/discovery.service.ts, backend/src/routes/__tests__/representatives.test.ts, shared/src/types/index.ts, frontend/src/components/representatives/RepresentativeDiscovery.tsx, docs/database-schema.md, this story file
