#!/usr/bin/env bash
# Nightly off-VM backup of LokTantra (Story 13.9, D38).
# Usage: backend/scripts/backup-offsite.sh [--dry-run]   (run from anywhere; uses the clone it lives in)
#   1. pg_dump of `loktantra` through backup-db.sh (verified with pg_restore --list)
#   2. Neo4j `neo4j-admin database dump`: stops the neo4j service only, dumps in a one-off container,
#      starts neo4j again (also on failure). The API serves Postgres data meanwhile; graph calls fail for ~1 min.
#   3. gpg --symmetric AES256 of both files, plaintext deleted, before anything leaves the VM
#   4. rclone upload to <remote>:<bucket>/loktantra/<UTC stamp>/, then remote copies older than 14 days deleted
# Env (all required; values are never printed):
#   OFFSITE_RCLONE_REMOTE    rclone remote name (an OCI Object Storage remote in ~/.config/rclone/rclone.conf)
#   OFFSITE_BUCKET           bucket name
#   OFFSITE_PASSPHRASE_FILE  file holding the gpg passphrase (mode 600; keep a copy OFF the VM, or the backups are useless)
# Optional: OFFSITE_KEEP_DAYS (14), NEO4J_DATABASE (neo4j), OFFSITE_WORK_DIR ($HOME/backups/loktantra), SHARED_DB_ENV.
set -euo pipefail

DRY_RUN=0
case "${1:-}" in
  "") ;;
  --dry-run) DRY_RUN=1 ;;
  *) echo "usage: $0 [--dry-run]" >&2; exit 2 ;;
esac

missing=()
for v in OFFSITE_RCLONE_REMOTE OFFSITE_BUCKET OFFSITE_PASSPHRASE_FILE; do
  [[ -n "${!v:-}" ]] || missing+=("$v")
done
((${#missing[@]} == 0)) || { echo "backup-offsite: missing env: ${missing[*]} (see docs/deployment.md, Off-VM backup)" >&2; exit 1; }
[[ -r "$OFFSITE_PASSPHRASE_FILE" && -s "$OFFSITE_PASSPHRASE_FILE" ]] \
  || { echo "backup-offsite: OFFSITE_PASSPHRASE_FILE is not a readable, non-empty file" >&2; exit 1; }
[[ "$OFFSITE_RCLONE_REMOTE" =~ ^[A-Za-z0-9._-]+$ && "$OFFSITE_BUCKET" =~ ^[A-Za-z0-9._-]+$ ]] \
  || { echo "backup-offsite: OFFSITE_RCLONE_REMOTE/OFFSITE_BUCKET may only use A-Z a-z 0-9 . _ -" >&2; exit 1; }
KEEP_DAYS="${OFFSITE_KEEP_DAYS:-14}"
[[ "$KEEP_DAYS" =~ ^[1-9][0-9]*$ ]] || { echo "backup-offsite: OFFSITE_KEEP_DAYS must be a positive integer" >&2; exit 1; }
NEO4J_DB="${NEO4J_DATABASE:-neo4j}"
for t in docker gpg rclone flock; do command -v "$t" >/dev/null || { echo "backup-offsite: $t not installed" >&2; exit 1; }; done

SCRIPTS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPTS/../.." && pwd)"
COMPOSE=(docker compose -f "$ROOT/docker-compose.vm.yml")
STAMP="$(date -u +%Y%m%d-%H%M%S)"
PREFIX="loktantra"
DEST="$OFFSITE_RCLONE_REMOTE:$OFFSITE_BUCKET/$PREFIX/$STAMP"

if ((DRY_RUN)); then
  cat <<EOF
backup-offsite --dry-run: env OK, tools OK. Would run:
  $SCRIPTS/backup-db.sh offsite                  (into a temp dir)
  ${COMPOSE[*]} stop neo4j
  ${COMPOSE[*]} run -T --no-deps --name <tmp> neo4j neo4j-admin database dump $NEO4J_DB --to-path=/tmp
  docker cp <tmp>:/tmp/$NEO4J_DB.dump <workdir>; docker rm <tmp>
  ${COMPOSE[*]} start neo4j
  gpg --symmetric --cipher-algo AES256 (passphrase file) on both dumps, plaintext removed
  rclone copy <workdir> $DEST/
  rclone delete --min-age ${KEEP_DAYS}d $OFFSITE_RCLONE_REMOTE:$OFFSITE_BUCKET/$PREFIX/
EOF
  exit 0
fi

umask 077
WORK_PARENT="${OFFSITE_WORK_DIR:-$HOME/backups/loktantra}"
mkdir -p "$WORK_PARENT" && chmod 700 "$WORK_PARENT"
# One run at a time: two runs would stop Neo4j twice and race on the work dir.
exec 9>"$WORK_PARENT/.offsite.lock"
flock -n 9 || { echo "backup-offsite: another run holds $WORK_PARENT/.offsite.lock" >&2; exit 1; }
WORK="$(mktemp -d "$WORK_PARENT/offsite-$STAMP.XXXXXX")"
DUMPER="loktantra-neo4j-dump-$STAMP"
NEO4J_STOPPED=0
cleanup() {
  docker rm -f "$DUMPER" >/dev/null 2>&1 || true
  if ((NEO4J_STOPPED)); then "${COMPOSE[@]}" start neo4j >/dev/null || echo "backup-offsite: START NEO4J BY HAND: ${COMPOSE[*]} start neo4j" >&2; fi
  rm -rf "$WORK"
}
trap cleanup EXIT

echo "[$STAMP] pg_dump"
BACKUP_DIR="$WORK" "$SCRIPTS/backup-db.sh" offsite
pg_file="$(find "$WORK" -maxdepth 1 -name 'loktantra-*-offsite.dump' -print -quit)"
[[ -n "$pg_file" ]] || { echo "backup-offsite: backup-db.sh left no dump" >&2; exit 1; }

echo "[$STAMP] neo4j dump (neo4j stopped)"
NEO4J_STOPPED=1
"${COMPOSE[@]}" stop neo4j >/dev/null
"${COMPOSE[@]}" run -T --no-deps --name "$DUMPER" neo4j \
  neo4j-admin database dump "$NEO4J_DB" --to-path=/tmp >/dev/null
# docker cp writes the file as the calling user (a bind mount would leave it owned by the neo4j uid).
docker cp "$DUMPER:/tmp/$NEO4J_DB.dump" "$WORK/neo4j-$STAMP.dump"
docker rm "$DUMPER" >/dev/null
"${COMPOSE[@]}" start neo4j >/dev/null
NEO4J_STOPPED=0
[[ -s "$WORK/neo4j-$STAMP.dump" ]] || { echo "backup-offsite: empty Neo4j dump" >&2; exit 1; }

echo "[$STAMP] encrypt"
for f in "$pg_file" "$WORK/neo4j-$STAMP.dump"; do
  gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-file "$OFFSITE_PASSPHRASE_FILE" \
    --symmetric --cipher-algo AES256 --output "$f.gpg" "$f"
  rm -f "$f"
done

echo "[$STAMP] upload to $DEST/"
rclone copy "$WORK" "$DEST/" --include '*.gpg'
# Prune only after this night's copy is up, so a failed upload never leaves the bucket empty.
rclone delete --min-age "${KEEP_DAYS}d" "$OFFSITE_RCLONE_REMOTE:$OFFSITE_BUCKET/$PREFIX/"
rclone lsl "$DEST/"
echo "[$STAMP] done"
