#!/usr/bin/env bash
#
# TaskFlow restore (IMPROVEMENT_PLAN 3.6) — companion to scripts/backup.sh.
#
# Restores a PostgreSQL dump (pg_dump -Fc, made by backup.sh) into the
# compose `postgres` service and optionally extracts an uploads tar back
# into the `uploads` volume (via the backend container's /data/uploads).
#
# WARNING: the database restore REPLACES the current database contents
# (pg_restore --clean --if-exists drops existing objects first). This is
# destructive; take a fresh backup first if you might need current data:
#   scripts/backup.sh
#
# Usage:
#   scripts/restore.sh <dump.file> [--uploads FILE] [--yes] [-h]
#
#   <dump.file>   REQUIRED. Path to a pg_dump -Fc file. The script refuses
#                 to run without an explicit dump path.
#   --uploads FILE  also extract this uploads tar.gz over /data/uploads
#                 (files are overwritten; unrelated files are kept).
#   --yes         skip the interactive confirmation (for automation).
#
# The compose stack must be up (the postgres service must be running);
# pg_restore runs inside the postgres container, so no DB port is needed.
# After a restore, restart the backend if anything looks stale:
#   docker compose restart backend

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

COMPOSE="docker compose"
DB_SERVICE="postgres"
BACKEND_SERVICE="backend"
UPLOADS_MOUNT="/data/uploads"

DB_USER="${POSTGRES_USER:-taskflow}"
DB_NAME="${POSTGRES_DB:-taskflow}"
if [ -f .env ]; then
  _u="$(grep -E '^POSTGRES_USER=' .env | tail -n1 | cut -d= -f2- || true)"
  [ -n "$_u" ] && DB_USER="$_u"
  _d="$(grep -E '^POSTGRES_DB=' .env | tail -n1 | cut -d= -f2- || true)"
  [ -n "$_d" ] && DB_NAME="$_d"
fi

log() { printf '[restore] %s\n' "$*"; }
die() { printf '[restore] ERROR: %s\n' "$*" >&2; exit 1; }

usage() {
  sed -n '2,30p' "$0" | sed 's/^# \{0,1\}//'
  exit 0
}

# --- args --------------------------------------------------------------------
DUMP=""
UPLOADS=""
ASSUME_YES=0
while [ $# -gt 0 ]; do
  case "$1" in
    --uploads) [ $# -ge 2 ] || die "--uploads needs a file"; UPLOADS="$2"; shift 2 ;;
    --yes|-y)  ASSUME_YES=1; shift ;;
    -h|--help) usage ;;
    -*)        die "unknown option '$1' — see --help" ;;
    *)
      [ -z "$DUMP" ] || die "only one dump file may be given (got '$DUMP' and '$1')"
      DUMP="$1"; shift ;;
  esac
done

# Guard rail: never run without an explicit dump path.
[ -n "$DUMP" ] || die "no dump file given — usage: scripts/restore.sh <dump.file> [--uploads FILE] [--yes]"
[ -f "$DUMP" ] || die "dump file not found: $DUMP"
DUMP="$(cd "$(dirname "$DUMP")" && pwd)/$(basename "$DUMP")"
if [ -n "$UPLOADS" ]; then
  [ -f "$UPLOADS" ] || die "uploads tar not found: $UPLOADS"
  UPLOADS="$(cd "$(dirname "$UPLOADS")" && pwd)/$(basename "$UPLOADS")"
fi

command -v docker >/dev/null 2>&1 || die "docker not found in PATH"
$COMPOSE version >/dev/null 2>&1 || die "docker compose not available"
$COMPOSE ps --status running 2>/dev/null | grep -q "$DB_SERVICE" \
  || die "compose service '$DB_SERVICE' is not running — start the stack first ($COMPOSE up -d)"

# --- confirmation ------------------------------------------------------------
echo
echo "  ABOUT TO RESTORE (destructive — current database contents are replaced):"
echo "    database : $DB_SERVICE/$DB_NAME (user $DB_USER)"
echo "    dump     : $DUMP"
if [ -n "$UPLOADS" ]; then
  echo "    uploads  : $UPLOADS -> $BACKEND_SERVICE:$UPLOADS_MOUNT (over existing files)"
else
  echo "    uploads  : (not touched)"
fi
echo
if [ "$ASSUME_YES" -ne 1 ]; then
  # Non-interactive stdin (cron etc.) must not silently proceed.
  [ -t 0 ] || die "refusing to restore without a TTY — re-run with --yes for automation"
  printf '  Type "restore" to continue: '
  read -r answer
  [ "$answer" = "restore" ] || die "aborted (no confirmation)"
fi

# --- database restore ----------------------------------------------------------
log "restoring database from $DUMP"
if ! $COMPOSE exec -T "$DB_SERVICE" \
      pg_restore -U "$DB_USER" -d "$DB_NAME" --clean --if-exists --no-owner \
      < "$DUMP"; then
  die "pg_restore failed — database may be partially restored; check $COMPOSE logs $DB_SERVICE"
fi
log "database restored"

# --- uploads restore -----------------------------------------------------------
if [ -n "$UPLOADS" ]; then
  log "extracting uploads tar into $BACKEND_SERVICE:$UPLOADS_MOUNT"
  if ! $COMPOSE exec -T "$BACKEND_SERVICE" tar -xzf - -C "$UPLOADS_MOUNT" < "$UPLOADS"; then
    die "uploads extraction failed"
  fi
  log "uploads restored"
fi

log "restore complete — verify the app, and consider '$COMPOSE restart backend'"
exit 0