#!/usr/bin/env bash
# Pre-migration backup of the loktantra database (Story 8.1, D13/D37).
# Usage: backend/scripts/backup-db.sh [label]   e.g. backup-db.sh pre-8-2
# Writes ~/backups/loktantra/loktantra-<UTC stamp>[-label].dump (pg_dump -Fc), verified with pg_restore --list.
# Dumps hold emails and password hashes: the folder is mode 700; never commit or upload them.
set -euo pipefail

ENV_FILE="${SHARED_DB_ENV:-/home/ubuntu/shared-db/.env}"
# Last matching line, value without surrounding quotes or CR; a missing key gives "" (the check below reports it).
env_get() { { grep -E "^$1=" "$ENV_FILE" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'"'"; }
LOKTANTRA_USER="$(env_get LOKTANTRA_USER)"
LOKTANTRA_DB="$(env_get LOKTANTRA_DB)"
[[ -n "$LOKTANTRA_USER" && -n "$LOKTANTRA_DB" ]] || { echo "LOKTANTRA_USER/LOKTANTRA_DB missing in $ENV_FILE" >&2; exit 1; }

[[ -z "${1:-}" || "$1" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "label may only use A-Z a-z 0-9 . _ -" >&2; exit 1; }
umask 077
DIR="${BACKUP_DIR:-$HOME/backups/loktantra}"
mkdir -p "$DIR" && chmod 700 "$DIR"
label="${1:+-$1}"
out="$DIR/loktantra-$(date -u +%Y%m%d-%H%M%S)${label}.dump"
[[ ! -e "$out" ]] || { echo "$out exists" >&2; exit 1; }
tmp="$out.tmp"
trap 'rm -f "$tmp"' EXIT # after the mv the .tmp is gone; on any failure or signal the partial dump goes

docker exec shared-postgres pg_dump -Fc -U "$LOKTANTRA_USER" -d "$LOKTANTRA_DB" > "$tmp"
entries="$(docker exec -i shared-postgres pg_restore --list < "$tmp" | { grep -vc '^;' || true; })"
[[ "$entries" -gt 0 ]] || { echo "pg_restore --list found no entries" >&2; exit 1; }
mv "$tmp" "$out"
echo "$out ($(du -h "$out" | cut -f1), $entries entries)"
