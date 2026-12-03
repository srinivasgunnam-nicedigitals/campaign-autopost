#!/bin/sh
# Nightly backup, run by supercronic in the `backup` service (see infra/backup.cron), or by hand:
#   docker compose -f infra/docker-compose.prod.yml --env-file .env.production run --rm backup backup.sh
#
# 1. pg_dump -Fc of the database and an mc mirror of the media bucket into /backups/<stamp>/
# 2. rclone copy of that folder to BACKUP_REMOTE/<stamp>/, then a one-way check of the copy
# 3. remote folders older than KEEP_DAYS are purged; local dated folders are removed
#
# Everything goes to stdout/stderr (the container log). Any failure exits non-zero, and the
# local folder is then kept for inspection (only the newest KEEP_LOCAL, so the disk cannot fill).
# BACKUP_PING_URL, when set, is called after a good run: a dead-man's switch that raises the
# alarm when the call stops arriving.
set -euo pipefail

KEEP_DAYS="${KEEP_DAYS:-14}"
LOCAL_ROOT=/backups
KEEP_LOCAL="${KEEP_LOCAL:-2}"

log() { echo "$(date '+%Y-%m-%dT%H:%M:%S%z') backup: $*"; }

finish() {
  rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "$(date '+%Y-%m-%dT%H:%M:%S%z') backup: FAILED (exit $rc)" >&2
  fi
}
trap finish EXIT

for name in PGHOST PGUSER PGPASSWORD PGDATABASE S3_ENDPOINT S3_ACCESS_KEY S3_SECRET_KEY S3_BUCKET BACKUP_REMOTE; do
  eval "value=\${$name:-}"
  if [ -z "$value" ]; then
    echo "backup: missing environment variable $name" >&2
    exit 2
  fi
done

# Folder names sort by date and are the only thing pruning trusts (object timestamps are the
# upload times, not the backup time).
# Folders left by failed runs: keep one fewer than KEEP_LOCAL, because this run adds one.
for old in $(ls -1d "$LOCAL_ROOT"/[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]_[0-9]* 2>/dev/null |
  sort -r | tail -n "+$KEEP_LOCAL"); do
  rm -rf "$old"
done

stamp="$(date '+%Y-%m-%d_%H%M%S')"
dir="$LOCAL_ROOT/$stamp"
mkdir -p "$dir/$S3_BUCKET"

log "start $stamp"

log "pg_dump $PGDATABASE"
pg_dump --format=custom --no-owner --file="$dir/$PGDATABASE.dump" "$PGDATABASE"

log "mirror bucket $S3_BUCKET"
mc_dir="$(mktemp -d)"
mc --config-dir "$mc_dir" --quiet alias set src "$S3_ENDPOINT" "$S3_ACCESS_KEY" "$S3_SECRET_KEY" >/dev/null
mc --config-dir "$mc_dir" --quiet --no-color mirror --overwrite "src/$S3_BUCKET" "$dir/$S3_BUCKET" >/dev/null
rm -rf "$mc_dir"

log "copy to remote $stamp/"
rclone copy --stats-log-level NOTICE "$dir" "$BACKUP_REMOTE/$stamp"
rclone check --one-way --log-level ERROR "$dir" "$BACKUP_REMOTE/$stamp"

# Keep KEEP_DAYS days of remote folders. Only names shaped like our stamps are considered, so
# anything else stored under BACKUP_REMOTE is never touched.
cutoff="$(date -d "@$(( $(date +%s) - KEEP_DAYS * 86400 ))" '+%Y%m%d')"
rclone lsf --dirs-only "$BACKUP_REMOTE" | while IFS= read -r entry; do
  name="${entry%/}"
  case "$name" in
    [0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]_[0-9][0-9][0-9][0-9][0-9][0-9]) ;;
    *) continue ;;
  esac
  day="$(echo "${name%%_*}" | tr -d '-')"
  if [ "$day" -lt "$cutoff" ]; then
    log "prune remote $name/"
    rclone purge "$BACKUP_REMOTE/$name"
  fi
done

# The copy is verified, so the local folders (this one and any left by an earlier failed run)
# are no longer needed. restore/ is the operator's scratch area and is left alone.
for old in "$LOCAL_ROOT"/[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]_[0-9]*; do
  [ -d "$old" ] && rm -rf "$old"
done

if [ -n "${BACKUP_PING_URL:-}" ]; then
  # The address can carry a token, so it is never printed.
  wget -q -T 30 -O /dev/null "$BACKUP_PING_URL" 2>/dev/null || log "warning: the success ping failed"
fi

log "done $stamp"
