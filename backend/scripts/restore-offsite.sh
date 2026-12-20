#!/usr/bin/env bash
# Restore drill for the off-VM backup (Story 13.9, D38). Never touches the live `loktantra` database.
# Usage:
#   backend/scripts/restore-offsite.sh --list                     # stamps in the bucket
#   backend/scripts/restore-offsite.sh <stamp> <scratch_db>       # e.g. 20261221-013000 loktantra_drill_20261221
# Downloads <remote>:<bucket>/loktantra/<stamp>/, decrypts both files, pg_restores the Postgres dump into a NEW
# database <scratch_db> on shared-postgres (refused if it exists or is the live DB), prints row counts, and checks
# the Neo4j dump decrypts to a non-empty file. Drop the scratch DB afterwards (the command is printed).
# Env: OFFSITE_RCLONE_REMOTE, OFFSITE_BUCKET, OFFSITE_PASSPHRASE_FILE (as backup-offsite.sh); SHARED_DB_ENV optional.
set -euo pipefail

missing=()
for v in OFFSITE_RCLONE_REMOTE OFFSITE_BUCKET OFFSITE_PASSPHRASE_FILE; do
  [[ -n "${!v:-}" ]] || missing+=("$v")
done
((${#missing[@]} == 0)) || { echo "restore-offsite: missing env: ${missing[*]}" >&2; exit 1; }
SRC="$OFFSITE_RCLONE_REMOTE:$OFFSITE_BUCKET/loktantra"

if [[ "${1:-}" == "--list" ]]; then rclone lsf --dirs-only "$SRC/"; exit 0; fi
[[ $# -eq 2 ]] || { echo "usage: $0 --list | <stamp> <scratch_db>" >&2; exit 2; }
STAMP="$1" DB="$2"
[[ "$STAMP" =~ ^[0-9]{8}-[0-9]{6}$ ]] || { echo "restore-offsite: stamp must look like 20261221-013000 (see --list)" >&2; exit 1; }
[[ "$DB" =~ ^[a-z][a-z0-9_]{0,62}$ ]] || { echo "restore-offsite: scratch_db must be lower-case a-z 0-9 _" >&2; exit 1; }
[[ -r "$OFFSITE_PASSPHRASE_FILE" && -s "$OFFSITE_PASSPHRASE_FILE" ]] \
  || { echo "restore-offsite: OFFSITE_PASSPHRASE_FILE is not a readable, non-empty file" >&2; exit 1; }

ENV_FILE="${SHARED_DB_ENV:-/home/ubuntu/shared-db/.env}"
env_get() { { grep -E "^$1=" "$ENV_FILE" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'"'"; }
LIVE_DB="$(env_get LOKTANTRA_DB)"
ROOT_USER="$(env_get POSTGRES_ROOT_USER)"
[[ -n "$LIVE_DB" && -n "$ROOT_USER" ]] || { echo "restore-offsite: LOKTANTRA_DB/POSTGRES_ROOT_USER missing in $ENV_FILE" >&2; exit 1; }
[[ "$DB" != "$LIVE_DB" && "$DB" != "loktantra" && "$DB" != "postgres" && "$DB" != template* ]] \
  || { echo "restore-offsite: refusing to restore into '$DB': use a scratch name" >&2; exit 1; }

PSQL=(docker exec -i shared-postgres psql -X -v ON_ERROR_STOP=1 -U "$ROOT_USER" -d postgres -tA)
exists="$("${PSQL[@]}" -c "SELECT 1 FROM pg_database WHERE datname = '$DB'")"
[[ -z "$exists" ]] || { echo "restore-offsite: database $DB exists; pick a new scratch name" >&2; exit 1; }

umask 077
WORK="$(mktemp -d "${OFFSITE_WORK_DIR:-$HOME/backups/loktantra}/restore-$STAMP.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

rclone copy "$SRC/$STAMP/" "$WORK/"
pg_enc="$(find "$WORK" -maxdepth 1 -name 'loktantra-*.dump.gpg' -print -quit)"
neo_enc="$(find "$WORK" -maxdepth 1 -name 'neo4j-*.dump.gpg' -print -quit)"
[[ -n "$pg_enc" && -n "$neo_enc" ]] || { echo "restore-offsite: $STAMP lacks the Postgres or Neo4j file" >&2; ls -l "$WORK" >&2; exit 1; }
for f in "$pg_enc" "$neo_enc"; do
  gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$OFFSITE_PASSPHRASE_FILE" --decrypt --output "${f%.gpg}" "$f"
done
pg_file="${pg_enc%.gpg}" neo_file="${neo_enc%.gpg}"
[[ -s "$neo_file" ]] || { echo "restore-offsite: Neo4j dump decrypted empty" >&2; exit 1; }

"${PSQL[@]}" -c "CREATE DATABASE \"$DB\"" >/dev/null
# Extensions (pg_trgm) need the superuser; ownership and grants stay with the root user in a scratch copy.
docker exec -i shared-postgres pg_restore --no-owner --no-acl --exit-on-error -U "$ROOT_USER" -d "$DB" < "$pg_file"
echo "Restored $STAMP into $DB. Row counts:"
docker exec -i shared-postgres psql -X -U "$ROOT_USER" -d "$DB" -c \
  'SELECT (SELECT count(*) FROM "Person") AS persons, (SELECT count(*) FROM "Tenure") AS tenures, (SELECT count(*) FROM "_prisma_migrations") AS migrations'
echo "Neo4j dump: $(du -h "$neo_file" | cut -f1) decrypted OK (not loaded)."
echo "Compare with the live DB, record the result in docs/deployment.md, then drop the copy:"
echo "  docker exec shared-postgres dropdb -U $ROOT_USER $DB"
