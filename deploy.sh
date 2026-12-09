#!/usr/bin/env bash
# TaskFlow deploy script — build and run the compose stack.
#
# Usage:
#   ./deploy.sh                build images, start stack, wait for health,
#                              then smoke-check /api/health
#   ./deploy.sh --no-build     skip image build, just (re)start
#   ./deploy.sh --backup       run scripts/backup.sh before pulling/restarting
#   ./deploy.sh --smoke        after deploy, run scripts/scenario.py (full
#                              end-to-end scenario) against the live stack
#   ./deploy.sh --down         stop and remove the stack
#   ./deploy.sh --status       show service/container status
#   ./deploy.sh --logs         tail stack logs
#
# Flags can be combined, e.g.:  ./deploy.sh --backup --smoke
set -euo pipefail

cd "$(dirname "$0")"

COMPOSE="docker compose"
API_HEALTH_URL="${API_HEALTH_URL:-http://localhost:8000/api/health}"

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

# --- smoke -------------------------------------------------------------------
# Post-deploy smoke: the API must answer /api/health with 200. On timeout,
# dump backend logs so the failure is diagnosable, then fail the deploy.
smoke_health() {
  local tries=30 i code
  log "Smoke check: GET $API_HEALTH_URL"
  for ((i = 1; i <= tries; i++)); do
    code=$(curl -fsS -o /dev/null -w '%{http_code}' --max-time 5 "$API_HEALTH_URL" 2>/dev/null || true)
    if [ "$code" = "200" ]; then
      log "Smoke check passed (HTTP 200)"
      return 0
    fi
    sleep 2
  done
  log "Smoke check FAILED — backend logs:"
  $COMPOSE logs --tail=100 backend || true
  die "smoke check timed out waiting for $API_HEALTH_URL"
}

# Full end-to-end scenario (TASKFLOW.md §14) against the deployed stack.
# Prefers the backend venv (already carries httpx/websockets); falls back to
# `uv run --with ...` or plain python3. Any scenario failure fails the deploy.
smoke_scenario() {
  log "Running end-to-end scenario (scripts/scenario.py)"
  if [ -x backend/.venv/bin/python ] \
     && backend/.venv/bin/python -c "import httpx, websockets" >/dev/null 2>&1; then
    backend/.venv/bin/python scripts/scenario.py \
      || die "scenario.py failed — stack deployed but scenario did not pass"
  elif command -v uv >/dev/null 2>&1; then
    uv run --with httpx --with websockets scripts/scenario.py \
      || die "scenario.py failed — stack deployed but scenario did not pass"
  else
    python3 scripts/scenario.py \
      || die "scenario.py failed — stack deployed but scenario did not pass"
  fi
  log "Scenario passed"
}

# --- actions -----------------------------------------------------------------
deploy() {
  local do_backup=0 do_smoke=0 build_flag="--no-build"
  for arg in "$@"; do
    case "$arg" in
      --build)    build_flag="" ;;
      --no-build) build_flag="--no-build" ;;
      --backup)   do_backup=1 ;;
      --smoke)    do_smoke=1 ;;
      *) die "unknown option '$arg' — see usage in the script header" ;;
    esac
  done

  preflight

  if [ "$do_backup" -eq 1 ]; then
    log "Pre-deploy backup (scripts/backup.sh)"
    scripts/backup.sh || die "backup failed — refusing to deploy over unbacked-up data"
  fi

  # Pull base images. Fail loudly on registry errors (IMPROVEMENT_PLAN 3.7):
  # a stale/broken pull must not silently ship the previous images.
  log "Pulling base images"
  $COMPOSE pull postgres redis || die "image pull failed — fix registry access or run with local images"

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

  smoke_health

  if [ "$do_smoke" -eq 1 ]; then
    smoke_scenario
  fi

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
  --backup|--smoke|--no-build|--build) deploy "$@" ;;
  "")       deploy --build ;;
  *)        die "unknown option '$1' — see usage in the script header" ;;
esac