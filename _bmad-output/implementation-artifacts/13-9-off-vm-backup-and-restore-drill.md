# Story 13.9: Off-VM Backup and Restore Drill

Status: review

## Story

As Kush,
I want LokTantra's data copied off the VM, encrypted, and restorable,
so that a disk failure is not fatal.

Implements: CV-NFR-6; D38.

## Acceptance Criteria

1. `backend/scripts/backup-offsite.sh` runs nightly: the 8.1 `pg_dump` plus a Neo4j `neo4j-admin database dump` (short stop window), encrypted before upload, pushed to OCI Object Storage with credentials from env; 14 days kept.
2. A first restore into a scratch database is done and recorded; the quarterly drill is in `docs/deployment.md`.

## State on 2026-12-20

- `backend/scripts/backup-db.sh` (Story 8.1) writes a verified `pg_dump -Fc` into `~/backups/loktantra/` on the VM disk; `BACKUP_DIR` overrides the folder.
- The host's `~/scripts/host-nightly.sh` (`host-nightly` systemd unit) dumps other projects to the same disk. Nothing leaves the VM.
- Neo4j 5 runs in `docker-compose.vm.yml` (service `neo4j`, volume `neo4j_data`, no host ports). Community edition: `neo4j-admin database dump` needs the database stopped.
- `rclone` and `gpg` are installed on the VM. No OCI credentials exist yet.

## Decisions (for the dev agent; change only with a note in the Dev Agent Record)

- **D-1 Reuse `backup-db.sh`.** The off-site script calls it with `BACKUP_DIR` set to a temp work dir and label `offsite`, so the dump is verified the same way and no extra plaintext copy piles up in `~/backups/loktantra/`.
- **D-2 Neo4j stop window.** `docker compose -f docker-compose.vm.yml stop neo4j`, one-off `run -T --no-deps --name <tmp> neo4j neo4j-admin database dump neo4j --to-path=/tmp`, `docker cp` out (the file lands owned by the calling user, not the container's neo4j uid), then `start neo4j`. An `EXIT` trap starts neo4j again on any failure. Never `docker compose up`.
- **D-3 Encrypt before upload.** `gpg --symmetric --cipher-algo AES256` with `--passphrase-file` (never on the command line), plaintext deleted right after. A symmetric passphrase rather than a key pair: one secret to keep off the VM.
- **D-4 Layout and retention.** `<remote>:<bucket>/loktantra/<UTC stamp>/{loktantra-*.dump.gpg,neo4j-*.dump.gpg}`; `rclone delete --min-age 14d` on the prefix runs only after the night's upload succeeds.
- **D-5 Nightly trigger outside the repo.** A separate cron line (in `docs/deployment.md`), not a step in `host-nightly.sh`, so an off-site failure does not hide or block the local backups.
- **D-6 Restore never touches the live DB.** `restore-offsite.sh` creates a new database, refuses `loktantra`, the `LOKTANTRA_DB` value, `postgres`, `template*`, and any existing name.

## Tasks / Subtasks

- [x] T1 `backend/scripts/backup-offsite.sh` (AC 1): env checks, `--dry-run`, lock, pg_dump via `backup-db.sh`, Neo4j dump with stop window, gpg, rclone upload, 14-day prune.
- [x] T2 `backend/scripts/restore-offsite.sh` (AC 2): `--list`, download, decrypt, `pg_restore` into a scratch DB, row counts, Neo4j dump decrypt check.
- [x] T3 `docs/deployment.md`: setup (OCI bucket, rclone remote, passphrase, env file), nightly cron line, quarterly drill, drill log table, disaster restore notes.
- [ ] T4 (owner, needs OCI credentials) Setup and first run, then the first restore drill recorded (AC 2). Exact commands:
  1. Follow `docs/deployment.md` → "Off-VM backup and restore drill", steps 1–3 (bucket, `rclone config create oci-backup s3 ...`, passphrase and `~/.config/loktantra/offsite.env`).
  2. ```bash
     cd /home/ubuntu/deploys/lok-tantra && git pull --ff-only
     set -a; . ~/.config/loktantra/offsite.env; set +a
     backend/scripts/backup-offsite.sh --dry-run
     backend/scripts/backup-offsite.sh                     # first real run; check neo4j is healthy after: docker compose -f docker-compose.vm.yml ps neo4j
     backend/scripts/restore-offsite.sh --list
     backend/scripts/restore-offsite.sh <stamp> loktantra_drill_$(date -u +%Y%m%d)
     docker exec shared-postgres psql -X -U <LOKTANTRA_USER> -d loktantra -c 'SELECT (SELECT count(*) FROM "Person"), (SELECT count(*) FROM "Tenure")'
     docker exec shared-postgres dropdb -U <POSTGRES_ROOT_USER> loktantra_drill_<date>
     ```
  3. Fill the first row of the drill table in `docs/deployment.md`; add the cron line (step 4 there); add the off-site backup to the host `CLAUDE.md` LokTantra row.

## Dev Notes

- Neo4j is a projection of Postgres (D16): if its dump is ever lost, `scripts/seed-neo4j.ts` rebuilds it. The dump still saves the rebuild time.
- Dumps hold emails and password hashes (see `backup-db.sh`): the work dir is mode 700 under `umask 077` and removed on exit; only `.gpg` files are uploaded (`--include '*.gpg'`).
- `flock` on `~/backups/loktantra/.offsite.lock` keeps a manual run and the nightly run from stopping Neo4j twice.
- OCI Object Storage is reached through its S3-compatible endpoint (`https://<namespace>.compat.objectstorage.<region>.oraclecloud.com`) with a Customer Secret Key; the free tier gives 20 GB.

### References

- Epic: `_bmad-output/planning-artifacts/epics.md`, Story 13.9.
- Architecture: `_bmad-output/planning-artifacts/architecture.md`, D38 (and D16 for Neo4j).
- Story 8.1 (`backup-db.sh`).

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

Local checks only (no credentials; no Docker, no cloud calls):

- `bash -n` on both scripts: OK. `shellcheck` is not installed on the VM.
- Missing env → exit 1, `backup-offsite: missing env: OFFSITE_RCLONE_REMOTE OFFSITE_BUCKET OFFSITE_PASSPHRASE_FILE ...`; bad argument → exit 2; unreadable passphrase file → exit 1; bucket name with `/` → exit 1.
- `--dry-run` with a test passphrase file → exit 0, prints the plan; the passphrase text does not appear in the output.
- `restore-offsite.sh`: missing env → exit 1; bad stamp → exit 1; scratch name `loktantra` → refused, exit 1 (before any Docker call).
- gpg round trip with the scripts' exact flags (encrypt, decrypt, `cmp`): OK.

### Completion Notes List

- AC 1: script done and dry-run tested; the real nightly run is untested until the owner adds OCI credentials (T4). Not run on the VM: the Neo4j `run`/`docker cp` dump path and the `pg_restore` into a scratch DB.
- AC 2: the drill is documented with a log table; the first recorded restore is the owner's T4.
- The host nightly script was not edited (outside the repo); the cron line is in `docs/deployment.md`.

### File List

- `backend/scripts/backup-offsite.sh` (new)
- `backend/scripts/restore-offsite.sh` (new)
- `docs/deployment.md`
- `CLAUDE.md`
- `_bmad-output/implementation-artifacts/13-9-off-vm-backup-and-restore-drill.md` (new)
- `_bmad-output/implementation-artifacts/sprint-status.yaml`
