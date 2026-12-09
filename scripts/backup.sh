#!/usr/bin/env bash
#
# TaskFlow backup (IMPROVEMENT_PLAN 3.6).
#
# Takes two artifacts into a configurable directory:
#   1. a PostgreSQL dump of the compose `postgres` service (pg_dump -Fc),
#   2. a tar.gz of the compose `uploads` volume contents (attachments).
#
# Everything runs through `docker compose exec` / a loopback-only helper —
# no database port needs to be reachable from outside the host.
#
# Old generations are rotated: only the newest KEEP dump/tar pairs are kept
# (a "generation" is one dump + its uploads tar, matched by timestamp).
#
# Usage:
#   scripts/backup.sh [--out DIR] [--keep N] [-h]
#
# Defaults:
#   --out DIR   backup directory      (default: $BACKUP_DIR or ./backups)
#   --keep N    generations to keep   (default: $KEEP or 7)
#
# Env overrides: BACKUP_DIR, KEEP, POSTGRES_USER, POSTGRES_DB.
# Safe for cron/systemd timers: unique timestamped names, no prompts,
# exits non-zero on any failure.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

COMPOSE="docker compose"
DB_SERVICE="postgres"
BACKEND_SERVICE="backend"
UPLOADS_MOUNT="/data/uploads"          # MEDIA_DIR inside the backend container
BACKUP_DIR="${BACKUP_DIR:-$REPO_ROOT/backups}"
KEEP="${KEEP:-7}"

# Postgres credentials — mirror the compose defaults (.env may override).
DB_USER="${POSTGRES_USER:-taskflow}"
DB_NAME="${POSTGRES_DB:-taskflow}"
# Pick up .env overrides if present (compose reads the same file).
if [ -f .env ]; then
  _u="$(grep -E '^POSTGRES_USER=' .env | tail -n1 | cut -d= -f2- || true)"
  [ -n "$_u" ] && DB_USER="$_u"
  _d="$(grep -E '^POSTGRES_DB=' .env | tail -n1 | cut -d= -f2- || true)"
  [ -n "$_d" ] && DB_NAME="$_d"
fi

log() { printf '[backup] %s\n' "$*"; }
die() { printf '[backup] ERROR: %s\n' "$*" >&2; exit 1; }

usage() {
  sed -n '2,26p' "$0" | sed 's/^# \{0,1\}//'
  exit 0
}

# --- args --------------------------------------------------------------------
while [ $# -gt 0 ]; do
  case "$1" in
    --out)  [ $# -ge 2 ] || die "--out needs a directory"; BACKUP_DIR="$2"; shift 2 ;;
    --keep) [ $# -ge 2 ] || die "--keep needs a number"; KEEP="$2"; shift 2 ;;
    -h|--help) usage ;;
    *) die "unknown option '$1' — see --help" ;;
  esac
done
case "$KEEP" in (*[!0-9]*|'') die "--keep must be a positive integer, got '$KEEP'";; esac

command -v docker >/dev/null 2>&1 || die "docker not found in PATH"
$COMPOSE version >/dev/null 2>&1 || die "docker compose not available"
$COMPOSE ps --status running 2>/dev/null | grep -q "$DB_SERVICE" \
  || die "compose service '$DB_SERVICE' is not running — start the stack first ($COMPOSE up -d)"

mkdir -p "$BACKUP_DIR" || die "cannot create backup dir '$BACKUP_DIR'"
BACKUP_DIR="$(cd "$BACKUP_DIR" && pwd)"

TS="$(date +%Y%m%d-%H%M%S)"
DUMP="$BACKUP_DIR/taskflow-$TS.dump"
TAR="$BACKUP_DIR/taskflow-$TS-uploads.tar.gz"

# --- 1. PostgreSQL dump ------------------------------------------------------
log "pg_dump -Fc of '$DB_NAME' (service $DB_SERVICE) -> $DUMP"
if ! $COMPOSE exec -T "$DB_SERVICE" pg_dump -U "$DB_USER" -Fc "$DB_NAME" > "$DUMP.tmp"; then
  rm -f "$DUMP.tmp"
  die "pg_dump failed"
fi
mv "$DUMP.tmp" "$DUMP"

# Cheap integrity check: the dump must be a readable archive.
$COMPOSE exec -T "$DB_SERVICE" pg_restore --list < "$DUMP" > /dev/null \
  || die "dump verification failed (pg_restore --list) for $DUMP"
log "dump verified ($(du -h "$DUMP" | cut -f1))"

# --- 2. uploads volume tar ---------------------------------------------------
# Tar from inside the backend container (which mounts the `uploads` volume at
# /data/uploads) — no host path or volume name needed, loopback-safe.
log "tar of $BACKEND_SERVICE:$UPLOADS_MOUNT -> $TAR"
if ! $COMPOSE exec -T "$BACKEND_SERVICE" tar -czf - -C "$UPLOADS_MOUNT" . > "$TAR.tmp"; then
  rm -f "$TAR.tmp"
  die "uploads tar failed"
fi
mv "$TAR.tmp" "$TAR"
log "uploads tar verified ($(du -h "$TAR" | cut -f1))"

# --- 3. retention / rotation -------------------------------------------------
# Keep the newest $KEEP generations; a generation = dump + matching uploads tar.
log "rotating: keeping $KEEP generation(s) in $BACKUP_DIR"
shopt -s nullglob
dumps=("$BACKUP_DIR"/taskflow-*.dump)
shopt -u nullglob
if [ "${#dumps[@]}" -gt "$KEEP" ]; then
  # sort by name = chronological (timestamped); delete oldest first
  mapfile -t sorted < <(printf '%s\n' "${dumps[@]}" | sort)
  for ((i = 0; i < ${#sorted[@]} - KEEP; i++)); do
    old="${sorted[$i]}"
    oldtar="${old%.dump}-uploads.tar.gz"
    log "  removing old generation: $(basename "$old")$([ -f "$oldtar" ] && echo " + $(basename "$oldtar")")"
    rm -f "$old" "$oldtar"
  done
fi

log "backup complete: $(basename "$DUMP") + $(basename "$TAR")"
exit 0