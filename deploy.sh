#!/usr/bin/env bash
# TaskFlow deploy script — build and run the compose stack.
#
# Usage:
#   ./deploy.sh              build images, start stack, wait for health
#   ./deploy.sh --no-build   skip image build, just (re)start
#   ./deploy.sh --down       stop and remove the stack
#   ./deploy.sh --status     show service/container status
#   ./deploy.sh --logs       tail stack logs
set -euo pipefail

cd "$(dirname "$0")"

COMPOSE="docker compose"
SERVICES="postgres redis backend frontend"

log() { printf '\n==> %s\n' "$*"; }
die() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

# --- preflight ---------------------------------------------------------------
preflight() {
  command -v docker >/dev/null 2>&1 || die "docker not found in PATH"
  $COMPOSE version >/dev/null 2>&1 || die "docker compose not available"

  [ -f .env ] || die ".env missing — copy .env.example and set SECRET_KEY / POSTGRES_PASSWORD"
  # Fail fast on the two required secrets before compose does it halfway.
  grep -qE '^SECRET_KEY=.+' .env || die "SECRET_KEY not set in .env"
  grep -qE '^POSTGRES_PASSWORD=.+' .env || die "POSTGRES_PASSWORD not set in .env"
}

wait_healthy() {
  local name=$1 tries=${2:-60}
  for ((i = 1; i <= tries; i++)); do
    local state
    state=$($COMPOSE ps --format '{{.Name}} {{.Health}}' | awk -v n="$name" '$1 ~ n {print $2; exit}')
    if [ "$state" = "healthy" ]; then
      log "$name is healthy"
      return 0
    fi
    # A container that exited/errored will never become healthy — bail early.
    local status
    status=$($COMPOSE ps --format '{{.Name}} {{.State}}' | awk -v n="$name" '$1 ~ n {print $2; exit}')
    case "$status" in
      exited|dead|unhealthy) die "$name ended with state '$status' — check: $COMPOSE logs $name" ;;
    esac
    sleep 2
  done
  die "$name did not become healthy in time — check: $COMPOSE logs $name"
}

# --- actions -----------------------------------------------------------------
deploy() {
  local build_flag="--no-build"
  [ "${1:-}" = "--build" ] && build_flag=""

  preflight
  log "Pulling base images (if needed)"
  $COMPOSE pull --ignore-pull-failures postgres redis || true

  if [ -z "$build_flag" ]; then
    log "Building backend + frontend images"
    $COMPOSE build
  else
    log "Skipping image build (--no-build)"
  fi

  log "Starting stack"
  $COMPOSE up -d

  for svc in postgres redis backend frontend; do
    wait_healthy "taskflow-${svc}-1"
  done

  log "Deploy complete"
  $COMPOSE ps
  echo
  echo "  Frontend : http://localhost:3000"
  echo "  API docs : http://localhost:8000/docs"
  echo "  Health   : curl -s http://localhost:8000/api/health"
}

down() {
  preflight
  log "Stopping stack"
  $COMPOSE down
  log "Stack stopped (volumes kept — use '$COMPOSE down -v' to wipe data)"
}

status() {
  $COMPOSE ps -a
}

logs() {
  $COMPOSE logs -f --tail=100
}

# --- entrypoint --------------------------------------------------------------
case "${1:-}" in
  --down)   down ;;
  --status) status ;;
  --logs)   logs ;;
  --no-build) deploy --no-build ;;
  "")       deploy --build ;;
  *)        die "unknown option '$1' — see usage in the script header" ;;
esac