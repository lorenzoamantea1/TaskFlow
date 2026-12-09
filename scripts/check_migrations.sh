#!/usr/bin/env bash
#
# Migration drift check (IMPROVEMENT_PLAN 3.3).
#
# The test suite builds its schema with Base.metadata.create_all and never
# touches migrations/, so a divergent migration would pass every other gate
# and only fail in production. This script closes that gap:
#
#   1. start a scratch Postgres 16 container (docker run, random loopback
#      port, no compose, no volumes),
#   2. run `alembic upgrade head` against it (reusing backend/alembic.ini +
#      migrations/env.py, pointed at the scratch DB via DATABASE_URL),
#   3. run an autogenerate comparison (alembic check, or a small
#      compare_metadata snippet on older alembic) and assert the diff is
#      EMPTY — models and migrations must agree,
#   4. remove the container on exit (trap), whatever happens.
#
# Usage:
#   scripts/check_migrations.sh
#
# Exit codes: 0 = no drift; non-zero = drift detected or setup failure.
#
# Requirements: docker (daemon reachable) and the backend venv
# (backend/.venv) or an `alembic` on PATH with the backend deps installed.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND_DIR="$REPO_ROOT/backend"

log()  { printf '==> %s\n' "$*"; }
fail() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

# --- prerequisites ---------------------------------------------------------
command -v docker >/dev/null 2>&1 || fail "docker is required but not on PATH."
docker info >/dev/null 2>&1 || fail "cannot reach the docker daemon (is docker running?)."

if [[ -x "$BACKEND_DIR/.venv/bin/alembic" ]]; then
  ALEMBIC="$BACKEND_DIR/.venv/bin/alembic"
  PY="$BACKEND_DIR/.venv/bin/python"
else
  ALEMBIC="$(command -v alembic || true)"
  [[ -n "$ALEMBIC" ]] || fail "backend/.venv not found and no 'alembic' on PATH."
  PY="$(command -v python3 || true)"
  [[ -n "$PY" ]] || fail "no python3 on PATH for the fallback drift check."
fi
[[ -f "$BACKEND_DIR/alembic.ini" ]] || fail "$BACKEND_DIR/alembic.ini not found."

# --- scratch Postgres -------------------------------------------------------
PG_IMAGE="${PG_IMAGE:-postgres:16-alpine}"
PG_USER="taskflow"
PG_DB="taskflow_drift_check"
# Throwaway credentials: the container is loopback-only, randomly ported and
# destroyed on exit; a random password just keeps the logs honest.
PG_PASS="$(openssl rand -hex 16 2>/dev/null || printf '%s%s' "$RANDOM" "$RANDOM")"
CID=""

cleanup() {
  if [[ -n "$CID" ]]; then
    docker rm -f "$CID" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT INT TERM

log "starting scratch Postgres ($PG_IMAGE) on a random loopback port"
if ! CID="$(docker run -d --rm \
  --name "taskflow-drift-check-$(date +%s)-$$" \
  -e POSTGRES_USER="$PG_USER" \
  -e POSTGRES_PASSWORD="$PG_PASS" \
  -e POSTGRES_DB="$PG_DB" \
  -p 127.0.0.1::5432 \
  "$PG_IMAGE")"; then
  fail "could not start the scratch Postgres container (docker run failed)."
fi

HOST_PORT=""
for _ in $(seq 1 30); do
  HOST_PORT="$(docker port "$CID" 5432/tcp 2>/dev/null | head -n1 | awk -F: '{print $NF}')" || true
  [[ -n "$HOST_PORT" ]] && break
  sleep 0.5
done
[[ -n "$HOST_PORT" ]] || fail "could not determine the scratch Postgres host port."

log "waiting for Postgres to accept connections (127.0.0.1:$HOST_PORT)"
READY=0
for _ in $(seq 1 60); do
  if docker exec "$CID" pg_isready -U "$PG_USER" -d "$PG_DB" -q >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 1
done
if [[ "$READY" -ne 1 ]]; then
  log "last 20 lines of container log:"
  docker logs --tail 20 "$CID" >&2 || true
  fail "scratch Postgres did not become ready within 60s."
fi

# --- point alembic at the scratch DB ---------------------------------------
# migrations/env.py prefers $DATABASE_URL over app settings; app.core.config
# also requires SECRET_KEY (>= 32 chars) at import time, so provide a
# throwaway one unless the caller already set a real value. Env vars take
# precedence over any local .env file.
export DATABASE_URL="postgresql+psycopg://${PG_USER}:${PG_PASS}@127.0.0.1:${HOST_PORT}/${PG_DB}"
export SECRET_KEY="${SECRET_KEY:-drift-check-secret-key-not-used-for-anything-0123456789}"

cd "$BACKEND_DIR"

log "alembic upgrade head (scratch database)"
if ! "$ALEMBIC" upgrade head; then
  fail "'alembic upgrade head' failed against the scratch database."
fi

# --- drift check: autogenerate diff must be empty --------------------------
if "$ALEMBIC" check -h >/dev/null 2>&1; then
  # alembic >= 1.9: `check` runs the autogenerate comparison and exits
  # non-zero (printing the pending ops) when the diff is not empty.
  log "alembic check (autogenerate diff against app models must be empty)"
  if ! "$ALEMBIC" check; then
    printf '\n' >&2
    printf 'MIGRATION DRIFT DETECTED: the SQLAlchemy models and the\n' >&2
    printf 'migrations/ chain disagree (see the operations listed above).\n' >&2
    printf 'Fix the model, or add a migration, so both agree.\n' >&2
    exit 1
  fi
else
  # Fallback for alembic < 1.9 (no `check` subcommand): compare metadata
  # directly against the migrated schema.
  log "compare_metadata drift check (alembic check unavailable; fallback)"
  if ! "$PY" - <<'PYEOF'
import os
import sys

from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import create_engine

from app.models import Base  # noqa: F401  (imports all models, registers metadata)

engine = create_engine(os.environ["DATABASE_URL"])

def include_object(obj, name, type_, reflected, compare_to):
    # Mirror migrations/env.py: the FTS artifacts are deliberately unmapped.
    if name in {"search_vector", "ix_tasks_search_vector"}:
        return False
    return True

try:
    with engine.connect() as connection:
        context = MigrationContext.configure(
            connection, opts={"compare_type": True, "include_object": include_object}
        )
        diffs = compare_metadata(context, Base.metadata)
finally:
    engine.dispose()

if diffs:
    print("Migration drift detected — autogenerate diff is not empty:", file=sys.stderr)
    for diff in diffs:
        print(f"  {diff}", file=sys.stderr)
    sys.exit(1)
print("No new upgrade operations detected.")
PYEOF
  then
    printf '\n' >&2
    printf 'MIGRATION DRIFT DETECTED: the SQLAlchemy models and the\n' >&2
    printf 'migrations/ chain disagree (see the operations listed above).\n' >&2
    printf 'Fix the model, or add a migration, so both agree.\n' >&2
    exit 1
  fi
fi

log "OK: migrations apply cleanly and models/migrations agree (empty diff)."