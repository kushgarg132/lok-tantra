#!/usr/bin/env bash
# Pre-migration backup of the loktantra database (Story 8.1, D13/D37).
# Usage: backend/scripts/backup-db.sh [label]   e.g. backup-db.sh pre-8-2
# Writes ~/backups/loktantra/loktantra-<UTC stamp>[-label].dump (pg_dump -Fc), verified with pg_restore --list.
# Dumps hold emails and password hashes: the folder is mode 700; never commit or upload them.
set -euo pipefail

ENV_FILE="${SHARED_DB_ENV:-/home/ubuntu/shared-db/.env}"
LOKTANTRA_USER="$(grep -E '^LOKTANTRA_USER=' "$ENV_FILE" | cut -d= -f2-)"
LOKTANTRA_DB="$(grep -E '^LOKTANTRA_DB=' "$ENV_FILE" | cut -d= -f2-)"
[[ -n "$LOKTANTRA_USER" && -n "$LOKTANTRA_DB" ]] || { echo "LOKTANTRA_USER/LOKTANTRA_DB missing in $ENV_FILE" >&2; exit 1; }

DIR="${BACKUP_DIR:-$HOME/backups/loktantra}"
mkdir -p "$DIR" && chmod 700 "$DIR"
label="${1:+-$1}"
out="$DIR/loktantra-$(date -u +%Y%m%d-%H%M%S)${label}.dump"
tmp="$out.tmp"
trap 'rm -f "$tmp"' ERR

docker exec shared-postgres pg_dump -Fc -U "$LOKTANTRA_USER" -d "$LOKTANTRA_DB" > "$tmp"
entries="$(docker exec -i shared-postgres pg_restore --list < "$tmp" | grep -vc '^;')"
[[ "$entries" -gt 0 ]] || { echo "pg_restore --list found no entries" >&2; exit 1; }
mv "$tmp" "$out"
echo "$out ($(du -h "$out" | cut -f1), $entries entries)"
