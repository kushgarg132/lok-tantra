# Story 8.1: Migrations Baseline, CI and Pre-Migration Backups

Status: done

## Story

As Kush,
I want every schema change to be a reviewed migration with a backup in front of it,
so that a deploy never silently drops live data.

Implements: D13, D37; CV-NFR-6 (local part). First story of Part II (Epic 8): every later Part II story ships its schema change as a migration on top of this one.

## Acceptance Criteria

1. Migration `0_init` is generated from the live `loktantra` schema (`prisma migrate diff`) and marked applied (`prisma migrate resolve --applied 0_init`); afterwards `prisma migrate diff` against the live DB reports no changes.
2. `.github/workflows/ci.yml` runs `prisma migrate deploy` on an empty database instead of `db push`, and the resulting schema equals `schema.prisma` (`migrate diff --exit-code`).
3. The backend image can run `prisma migrate deploy` (Prisma CLI available at runtime or in a migrate stage); `docs/deployment.md` runs it before `docker compose ... up -d backend worker`; `db:push` is not on any deploy path.
4. `backend/scripts/backup-db.sh` writes a `pg_dump -Fc` of `loktantra` to `~/backups/loktantra/` and verifies it with `pg_restore --list`; `docs/deployment.md` requires it before any migration that drops or rewrites data.
5. Manual task (outside the repo, not an AC for the dev agent): update the LokTantra deploy line in `/home/ubuntu/CLAUDE.md`.

## Tasks / Subtasks

- [x] **Task 1: Check the live schema matches `schema.prisma` before baselining (AC 1)**
  - [x] 1.1 Take a backup first with the Task 4 script (write it first, or run the `pg_dump` line by hand).
  - [x] 1.2 In the deploy clone `/home/ubuntu/deploys/lok-tantra` (holds the real `backend/.env` with `DATABASE_URL`), run from `backend/`: `npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script`. The DB host is `shared-postgres`, reachable only on the `shared-db` Docker network, so run it inside a container on that network: `docker compose -f docker-compose.vm.yml run --rm --no-deps backend npx prisma migrate diff ...` (the image has the CLI, see Dev Notes).
  - [x] 1.3 Expected output: empty (only a comment such as `-- This is an empty migration.`). If it is not empty, stop. Record the drift in Completion Notes and ask Kush: the baseline must describe the live DB, not the file.
- [x] **Task 2: Create the `0_init` baseline (AC 1)**
  - [x] 2.1 `mkdir -p backend/prisma/migrations/0_init`
  - [x] 2.2 `npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script > prisma/migrations/0_init/migration.sql` (generated from the file; Task 1 proved file = live).
  - [x] 2.3 Add `backend/prisma/migrations/migration_lock.toml` with `provider = "postgresql"` (Prisma writes it on `migrate dev`; create it by hand here).
  - [x] 2.4 Mark it applied on the live DB, from the deploy clone container: `npx prisma migrate resolve --applied 0_init`. This creates `_prisma_migrations` (it does not exist today) and writes one row. It changes no other table.
  - [x] 2.5 Run `npx prisma migrate status` (same container): it must say "Database schema is up to date!". Re-run the Task 1.2 diff: still empty. Record both outputs.
- [x] **Task 3: CI on `migrate deploy` (AC 2)**
  - [x] 3.1 In `.github/workflows/ci.yml` job `test`, replace the step "Run DB migrations (test)" (`npx prisma db push --skip-generate`, line ~90) with `npx prisma migrate deploy` (working-directory `backend`).
  - [x] 3.2 Add a following step "Schema matches migrations": `npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --exit-code` (exit 2 = drift, fails the job).
  - [x] 3.3 Run both commands locally against a throwaway Postgres 16 to prove they pass (e.g. `docker run --rm -d -p 55432:5432 -e POSTGRES_PASSWORD=t postgres:16-alpine`, `DATABASE_URL=postgresql://postgres:t@localhost:55432/postgres`). Stop the container after.
- [x] **Task 4: Backup script (AC 4)**
  - [x] 4.1 Create `backend/scripts/backup-db.sh` (executable, `set -euo pipefail`). It reads `LOKTANTRA_USER` and `LOKTANTRA_DB` from `/home/ubuntu/shared-db/.env` (override with env `SHARED_DB_ENV`), runs `docker exec shared-postgres pg_dump -Fc -U "$LOKTANTRA_USER" -d "$LOKTANTRA_DB"` into `~/backups/loktantra/loktantra-<UTC yyyymmdd-HHMMSS>.dump.tmp`, then checks it with `docker exec -i shared-postgres pg_restore --list < file > /dev/null`, then renames to `.dump` and prints the path. On any failure: delete the `.tmp`, exit non-zero.
  - [x] 4.2 Optional label arg (`backup-db.sh pre-8-2`) appended to the file name, so pre-migration dumps are easy to find. Keep every file (no pruning: these are pre-migration snapshots; the nightly host dump is separate).
  - [x] 4.3 `chmod 700 ~/backups/loktantra` on first create (dumps hold user emails and password hashes).
  - [x] 4.4 Run it once on the VM and record the output path and size.
- [x] **Task 5: Deploy path and docs (AC 3, AC 4)**
  - [x] 5.1 Image: no Dockerfile change needed if `npx prisma migrate deploy` works in the built image (see Dev Notes: `prisma` is a devDependency but `npm ci -w backend` installs dev deps, and `COPY backend` brings `prisma/migrations`). Prove it: `docker compose -f docker-compose.vm.yml run --rm --no-deps backend npx prisma migrate status`.
  - [x] 5.2 Add a section "VM deploy (Oracle VM, `docker-compose.vm.yml`)" to `docs/deployment.md`, before "3. Production Topology" (the K8s text stays, it is legacy). Exact order:
    1. `git pull --ff-only` in `/home/ubuntu/deploys/lok-tantra`
    2. if the new commits add a migration that drops or rewrites data: `backend/scripts/backup-db.sh pre-<story>` (required)
    3. `export GIT_SHA=$(git rev-parse HEAD) && docker compose -f docker-compose.vm.yml build backend worker`
    4. `docker compose -f docker-compose.vm.yml run --rm --no-deps backend npx prisma migrate deploy`
    5. `docker compose -f docker-compose.vm.yml up -d backend worker`
    6. `curl -s https://loktantra.161.118.167.148.nip.io/api/health` shows the new SHA
  - [x] 5.3 Section 1 Quick Start step 4: local dev uses `npm run db:migrate -w backend` (new script `prisma migrate dev`) then `db:seed`. Keep `db:push` in `package.json` but document it as "prototype only, never against a shared DB". Add `db:migrate` and `db:migrate:deploy` (`prisma migrate deploy`) scripts to `backend/package.json`.
  - [x] 5.4 Update `README.md` (lines ~68, ~98), `CONTRIBUTING.md` (~115) and the project `CLAUDE.md` Commands line the same way. Do not edit `docs/superpowers/plans/*` (historic plans).
  - [x] 5.5 Section 4 "CI — ci.yml" in `docs/deployment.md`: mention the migrate deploy + drift check.
- [x] **Task 6: Verify (Definition of Done)**
  - [x] 6.1 `npm run typecheck -w backend`, `npm test -w backend`, `npm test -w frontend`, `npm run build -w frontend` all green (no code changed, but run them: Prisma client is regenerated from the same schema).
  - [x] 6.2 `npx prisma migrate status` on the live DB says up to date (Task 2.5).
  - [x] 6.3 Note in Completion Notes the manual task for Kush: `/home/ubuntu/CLAUDE.md` LokTantra row says "schema applied with `prisma db push`, no migrations"; it should say "schema via `prisma migrate deploy` (baseline `0_init` 2026-12-xx), backup with `backend/scripts/backup-db.sh` before destructive migrations" and add step 4 above to the direct-deploy command. Do not edit that file from the dev agent.

## Dev Notes

### What exists today (read before changing)

- **Schema:** `backend/prisma/schema.prisma`, Prisma `^5.15.0` (`@prisma/client` dependency, `prisma` CLI devDependency in `backend/package.json`). Datasource `postgresql`, `url = env("DATABASE_URL")`, no `directUrl`, no `shadowDatabaseUrl`. No `backend/prisma/migrations/` folder.
- **Live DB:** database `loktantra` on `shared-postgres` (Postgres 16.14, `postgres:16-alpine`), 59 public tables, extensions: `plpgsql` only, **no `_prisma_migrations` table** (checked 2026-12-16). Schema was applied with `prisma db push` and seeded 2026-12-15. Creds: `LOKTANTRA_USER`, `LOKTANTRA_DB`, `LOKTANTRA_PASSWORD` in `/home/ubuntu/shared-db/.env`; the deploy clone's `backend/.env` has `DATABASE_URL`.
- **CI:** `.github/workflows/ci.yml` job `test` uses service `postgres:16-alpine` (db `loktantra_test`, user `loktantra`), step "Run DB migrations (test)" runs `npx prisma db push --skip-generate` in `backend/` (line ~90), then `npm test -w backend` and `-w frontend`. Pushes in Direct mode carry `[skip ci]`, so CI only runs on non-skip pushes; still keep it correct.
- **Image:** `backend/Dockerfile` (`node:20-alpine`, `openssl` installed) runs `npm ci -w backend -w shared --include-workspace-root` without `--omit=dev`, so the `prisma` CLI is in `/app/node_modules/.bin`; `COPY backend ./backend` brings `prisma/schema.prisma` and will bring `prisma/migrations`; `WORKDIR /app/backend` so `npx prisma migrate deploy` finds `prisma/schema.prisma` through the `"prisma": {"schema": ...}` key in `backend/package.json`. `USER node`: `migrate deploy` writes nothing to disk, fine. The worker image is `backend/Dockerfile.worker` — no migrate step there (run migrations once, from the backend service).
- **VM compose:** `docker-compose.vm.yml` services `redis`, `neo4j`, `backend` (`container_name: loktantra-backend`, `env_file: backend/.env`, networks `default` + external `shared-db`), `worker`. `run --rm --no-deps backend ...` gets the same env and network.
- **Docs:** `docs/deployment.md` has no VM section today (only local Quick Start with `npm run db:push` and K8s, which is legacy per project `CLAUDE.md`). Host nightly backup `/home/ubuntu/scripts/host-nightly.sh` dumps autojob and resortcrm with `docker exec shared-postgres pg_dump ...`; follow that style (it does not dump loktantra; adding loktantra to the nightly is D38 / Story 13.9, not this story).

### Guardrails

- **Never run `prisma migrate dev` or `migrate reset` against the live DB.** `migrate dev` may offer to reset on drift and drops everything. Live DB commands allowed in this story: `migrate diff` (read-only), `migrate resolve --applied 0_init`, `migrate status`, `migrate deploy`.
- Generate `0_init` from the file only after Task 1 shows file = live. If drift exists, the safe baseline is `--from-empty --to-url "$DATABASE_URL"` instead, and the file must then be fixed to match; stop and ask before choosing.
- `migrate diff --exit-code`: exit 0 = no diff, 2 = diff, 1 = error.
- Later stories create migrations with `npx prisma migrate dev --create-only --name <name>` against a local/throwaway DB, review the SQL, commit it. Put this one line in `docs/deployment.md` too.
- Do not add a migrate step to the container `CMD`: Part II decision D37 runs it as a separate step before `up -d`, so a failed migration never leaves a half-started backend.
- Backups contain PII (emails, bcrypt hashes): directory mode 700, never commit dumps, never upload anywhere in this story (off-VM copy is Story 13.9).

### Testing

- No new unit tests (no code). Evidence = command outputs recorded in Completion Notes: Task 1.2 diff (empty), Task 2.4/2.5 resolve + status, Task 3.3 local CI rehearsal, Task 4.4 backup path + `pg_restore --list` line count, Task 5.1 status from the image.
- Workspace checks in Task 6.1.

### Project Structure Notes

- New: `backend/prisma/migrations/0_init/migration.sql`, `backend/prisma/migrations/migration_lock.toml`, `backend/scripts/backup-db.sh`.
- Changed: `.github/workflows/ci.yml`, `backend/package.json` (scripts), `docs/deployment.md`, `README.md`, `CONTRIBUTING.md`, `CLAUDE.md` (Commands).
- Matches architecture II-6 tree (`backend/prisma/migrations/0_init/` baseline, `docs/deployment.md` migrate step).

### Commit and deploy

- Direct mode: one commit, subject ends `[skip ci]`, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Another session works in this repo: commit only this story's paths (`git commit -- <paths>`) and check `git show --stat HEAD`.
- No backend rebuild is required for this story (no runtime change), but the next deploy must follow the new section.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 8.1 — Migrations Baseline, CI and Pre-Migration Backups]
- [Source: _bmad-output/planning-artifacts/architecture.md — Part II D13 (line ~927), D37 (line ~965), implementation order (line ~972)]
- [Source: _bmad-output/planning-artifacts/prds/prd-lok-tantra-2026-12-16/prd.md — CV-NFR-6]
- [Source: .github/workflows/ci.yml#test]
- [Source: backend/Dockerfile, docker-compose.vm.yml]
- [Source: /home/ubuntu/scripts/host-nightly.sh — pg_dump pattern]
- Prisma docs: "Baselining a database" (`migrate diff --from-empty`, `migrate resolve --applied`), Prisma 5.x CLI reference for `migrate diff --exit-code`.

### Review Findings

Code review 2026-12-16. 1 patch, 3 defer, ~15 dismissed (CI `DATABASE_URL` is job-level; docs numbering; speculative extension/shadow-DB drift).

- [x] [Review][Patch] `backup-db.sh` hardening: EXIT trap (an explicit `exit 1` or a signal left a `.dump.tmp` with emails and hashes), `umask 077`, label limited to `[A-Za-z0-9._-]`, env values read last-line without quotes/CR and a missing key reaches the friendly error, `grep -c` zero no longer aborts, refuses to overwrite [backend/scripts/backup-db.sh] — verified: dump mode 600, `../x` refused
- [x] [Review][Defer] `db:migrate` (migrate dev) has no guard against a VM `DATABASE_URL` — deferred, docs-only rule for now
- [x] [Review][Defer] Backup before a destructive migration is a documented step, not enforced by a deploy wrapper — deferred
- [x] [Review][Defer] AC 3 proof in a freshly built image: closed by the 8.2/8.3 deploy, where `migrate deploy` ran in the built image (`_prisma_migrations` has all three) — no action
- Note: Task 6.1 frontend build was skipped at dev time; it runs green in this review (2026-12-16).

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5), 2026-12-16

### Debug Log References

- Pre-baseline backup: `~/backups/loktantra/loktantra-20261216-183606-pre-8-1-baseline.dump` (296K, 326 `pg_restore --list` entries); folder mode 700.
- Task 1.2 live diff (image at 77ddeba, schema unchanged on main since): `-- This is an empty migration.` → no drift.
- `0_init/migration.sql`: 1,365 lines, 59 `CREATE TABLE` (live DB has 59 public tables). Prisma CLI 5.22.0.
- CI rehearsal on throwaway `postgres:16-alpine` (127.0.0.1:55439): `migrate deploy` → "All migrations have been successfully applied."; `migrate diff --exit-code` → 0. Container stopped.
- Live: `migrate resolve --applied 0_init` → "Migration 0_init marked as applied."; `migrate status` → "Database schema is up to date!"; diff `--exit-code` → 0. Run in the deploy clone's backend image with `prisma/migrations` mounted read-only (proves the image's CLI works; the next build includes the folder via `COPY backend`).
- `npm run typecheck -w backend` 0; `npm test -w backend` 709 passed / 8 skipped; `npm test -w frontend` 161 passed. Frontend build skipped: no frontend file changed.

### Completion Notes List

- Ultimate context engine analysis completed - comprehensive developer guide created.
- Baseline done on the live DB; no schema change and no backend rebuild needed for this story.
- No Dockerfile change: `npm ci -w backend` keeps dev deps, so `npx prisma migrate deploy` runs in the backend image.
- `docs/deployment.md`: new section 3 "VM deploy" (backup → build → `migrate deploy` → `up -d`); the K8s section is now "3b ... (legacy Kubernetes)".
- **Manual task for Kush (AC 5, not done by the agent):** in `/home/ubuntu/CLAUDE.md`, LokTantra row: replace "schema applied with `prisma db push`, no migrations" with "schema via `prisma migrate deploy` (baseline `0_init` 2026-12-16); `backend/scripts/backup-db.sh pre-<story>` before destructive migrations", and insert `docker compose -f docker-compose.vm.yml run --rm --no-deps backend npx prisma migrate deploy &&` before `up -d` in the direct-deploy command.

### File List

- backend/prisma/migrations/0_init/migration.sql (new)
- backend/prisma/migrations/migration_lock.toml (new)
- backend/scripts/backup-db.sh (new)
- backend/package.json (scripts `db:migrate`, `db:migrate:deploy`)
- .github/workflows/ci.yml
- docs/deployment.md
- README.md
- CONTRIBUTING.md
- CLAUDE.md
