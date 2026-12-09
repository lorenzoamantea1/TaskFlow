# Testing guide

Four complementary layers, all runnable from a clean checkout.

## 1 · Backend — pytest (56 tests)

```bash
cd backend && .venv/bin/python -m pytest tests/ -q
# quality gates (also run in CI):
.venv/bin/ruff check app/ tests/ migrations/    # lint
.venv/bin/mypy app/                              # types
.venv/bin/python -m pytest tests/ -q --cov=app  # tests + coverage
```

Dev tooling (`ruff`, `mypy`, `pytest-cov`) is pinned in
`requirements-dev.txt`; config lives in `backend/pyproject.toml`. Ruff's
selection deliberately ignores `B008` (the FastAPI `Depends()` default-argument
idiom).

- **No services required**: each test gets a fresh in-memory SQLite
  (StaticPool) with the real SQLAlchemy models, injected by overriding the
  `get_db` dependency; the app runs in-process via `httpx.ASGITransport`.
- `tests/conftest.py` pins the environment (SECRET_KEY, `DEBUG=true`,
  `REDIS_URL=""` → in-memory revocation store, huge rate limits) *before* the
  app imports, registers users/projects/tasks helpers.
- Coverage: auth flows incl. refresh rotation + password reset; RBAC matrix
  (viewer/member/admin/owner incl. owner-only project & team delete);
  CRUD + list filters/sorting/paging; Kanban move persistence; comments &
  mention/assignment notifications; attachment allow-list/size/download
  round-trip; analytics payload shapes; `ConnectionManager` fan-out unit
  tests; plus a hardening suite (`tests/test_hardening.py`): team-link
  membership requirement, archived-listing defaults, WS 4401 rejects,
  rate-limit 429, deadline-scan dismissal/archived scoping, bcrypt 72-byte
  password limit, null-on-update 422s, LIKE wildcard escaping, reset
  session revocation, and activity-feed visibility gating.

## 2 · Frontend — vitest (59 tests)

```bash
cd frontend && npm run test          # single run
npm run test:watch
npm run typecheck                    # tsc --noEmit
npm run coverage                     # vitest run --coverage (v8 provider)
# memory-constrained machines (fork workers can time out):
npx vitest run --maxWorkers=2
```

- jsdom + Testing Library; `src/test/fetchMock.ts` intercepts all `fetch`
  (unmocked calls throw) and `vitest.setup.ts` stubs ResizeObserver/matchMedia.
- Coverage: Kanban math (`computeDropPosition`, `planTaskMoveByIds` incl.
  the filtered-board drag regression, filters, grouping), percent formatting
  scale, API client (envelopes, `ApiError`, bearer header, qs serialization),
  WebSocket cache patching (`applyWsEvent`), TaskCard render incl. overdue
  semantics, auth store login/error/logout, form validation rules.
- Static quality: `npm run lint` (eslint, react-hooks rules enforced) and
  `npm run build` (full type-check via Turbopack).

## 3 · End-to-end scenario (36 checks)

Implements the TASKFLOW.md §14 walkthrough against a **running** API with
`DEBUG=true`:

```bash
uv run --with httpx --with websockets scripts/scenario.py
# custom target:
SCENARIO_API=http://localhost:8000 SCENARIO_WS=ws://localhost:8000/ws \
  uv run --with httpx --with websockets scripts/scenario.py
```

Register → verify → projects/members → tasks with tags → Kanban drag moves
→ comments & mentions → notification fan-out → **two concurrent WebSocket
sessions** observing the same board live → attachments → analytics → RBAC
negative checks → password recovery → ordering persistence.

### 3.1 · End-to-end (Playwright — real browser)

Browser golden paths (IMPROVEMENT_PLAN 3.4). Where §3 talks to the API over
HTTP/WS directly, this layer drives the **actual UI** in headless Chromium
against the running compose stack: auth forms, project/task creation, kanban
drag-and-drop, delete redirects, two-browser-context realtime updates over
WebSocket, 401/refresh session handling, and auth redirects. Routes and RBAC
gating are exercised exactly as shipped (UI_REDESIGN_PLAN §11 — nothing about
the app is changed to make these pass).

**Specs** (`frontend/e2e/`, 7 tests):

| File | Asserts |
| --- | --- |
| `golden-path.spec.ts` | register → sign out → login → create project → create task → **mouse-drag** a card To Do → In Progress, then reload to prove the move persisted server-side |
| `auth-redirect.spec.ts` | unauthenticated visits to `/dashboard` and a project board land on `/login` with the login form rendered |
| `task-delete.spec.ts` | deleting a task from its detail page (kebab → confirm dialog) redirects to the **project page** — heading visible, no "Project unavailable" error screen, task gone from the list (the IMPROVEMENT_PLAN 1.2 dead end) |
| `realtime.spec.ts` | two browser contexts: A drags a task while B watches the same board — B sees the card move columns **without reloading** (WS event → cache patch), with B's socket confirmed connected first |
| `session-401.spec.ts` | (1) expired access token + valid refresh token → silent `POST /api/auth/refresh` → retry → session survives, tokens rotated in storage; (2) both tokens dead → navigation redirects to `/login`, no crash, no stale user data on the page |

**Prerequisites**

- The compose stack is up: `docker compose up -d --wait` from the repo root
  (API on :8000, frontend on :3000). The Playwright config deliberately does
  **not** manage a `webServer` — the stack is external.
- Root `.env` with `SECRET_KEY` and `POSTGRES_PASSWORD` (compose fails fast
  without them; `.env.example` is the template).
- Node 22+ and `frontend/` dependencies installed (`npm ci`).

**Install + run**

```bash
cd frontend
npm run test:e2e:install   # one-time: playwright install --with-deps chromium
npm run test:e2e           # runs against E2E_BASE_URL (default http://localhost:3000)
```

Optional env: `E2E_BASE_URL` (frontend origin) and `E2E_API_URL` (backend
origin, default `http://localhost:8000`, used for the specs' own API
provisioning). On machines where the home directory (`~/.cache/ms-playwright`)
is read-only, point Playwright at a writable browser dir for **both**
commands — keep it **outside** the repo tree, because ESLint scans everything
under `frontend/` that isn't in its ignore list:
`PLAYWRIGHT_BROWSERS_PATH=/tmp/ms-playwright npm run test:e2e[:install]`.

**Behaviour notes**

- Specs are self-provisioning: every test registers uniquely-suffixed users
  and creates its own project/tasks, so no seeding is needed and the suite can
  be re-run against a dirty stack freely.
- The suite runs serially (`workers: 1`) and **self-paces against the backend
  auth rate limit** (`RATE_LIMIT_AUTH_PER_MIN`, default 10 `POST /api/auth*`
  per minute per client IP): the helpers budget ≤ 8 auth calls per minute and
  sleep out the fixed 60 s window when exhausted, with a one-shot 429
  retry backstop. Full suite ≈ 1–2 minutes, most of it rate-limit waiting.
- Kanban drags use the **mouse** path (press on the card → stepped trusted
  moves → release over the target column), which works headless; the helpers
  also ship the keyboard path (focus handle, Space, arrow keys, Space) that
  `ui-review/kbd-dnd.mjs` proved, as a documented fallback.
- Failure artifacts land in `frontend/test-results/` (screenshots + trace:
  `npx playwright show-trace <zip>`); both artifact dirs are gitignored.

**CI job steps** (for the lead to add to `.github/workflows/ci.yml` — the
workflow is intentionally not touched here; mirrors the scenario-smoke job's
env placeholders and health-wait):

```yaml
  e2e:
    name: Browser E2E (Playwright)
    runs-on: ubuntu-latest
    env:
      # CI-only placeholders; compose requires them to exist (fail-fast).
      SECRET_KEY: ci-only-secret-key-not-for-production-use
      POSTGRES_PASSWORD: ci-only-password
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
          cache: npm
          cache-dependency-path: frontend/package-lock.json
      - name: Install frontend dependencies
        run: npm ci --no-audit --no-fund
        working-directory: frontend
      - name: Install Playwright chromium
        run: npx playwright install --with-deps chromium
        working-directory: frontend
      - name: Start stack (waits on healthchecks)
        run: docker compose up -d --wait
      - name: Wait for API health
        run: |
          for _ in $(seq 1 30); do
            if curl -fsS http://localhost:8000/api/health; then
              echo
              exit 0
            fi
            sleep 2
          done
          echo "::error::backend never became healthy"
          docker compose logs backend
          exit 1
      - name: Run E2E suite
        run: npm run test:e2e
        working-directory: frontend
      - name: Tear down stack
        if: always()
        run: docker compose down -v
```

## 4 · CI — `.github/workflows/ci.yml`

Four jobs mirror the commands above plus the documented Docker stack:
**backend** (ruff + mypy + pytest with coverage), **frontend** (eslint +
`tsc --noEmit` + vitest), **docker-build** (`docker compose build` for both
images), and **scenario-smoke** (boots the compose stack with `DEBUG=true`,
waits on `/api/health`, then runs `scripts/scenario.py` — the §14 acceptance
scenario; `DEBUG=true` is deliberate there because the debug-token flows are
otherwise unreachable without an SMTP server). No extra secrets or services:
every step is a command that runs locally. A fifth job — browser E2E via
Playwright (§3.1) — is fully specified there and ready to be wired in.

### 4.1 · Migration drift check — `scripts/check_migrations.sh`

The pytest suite builds its schema with `Base.metadata.create_all` and never
exercises `migrations/`, so a divergent migration would pass every other gate
and only fail in production (IMPROVEMENT_PLAN 3.3). This script closes that
gap: it starts a scratch `postgres:16-alpine` container (plain `docker run`,
random loopback port, no compose/volumes/credentials, removed on exit via
trap), runs `alembic upgrade head` against it, then asserts that an
autogenerate comparison of the migrated schema vs. the app's model metadata
produces an **empty** diff (`alembic check` on alembic ≥ 1.9 — the pinned
version — with a `compare_metadata` fallback for older releases).

```bash
./scripts/check_migrations.sh   # exit 0 = no drift; non-zero prints the drift
```

Requirements: a reachable Docker daemon and `backend/.venv` (or an `alembic`
on PATH with the backend deps). Takes ~30 s. In CI, run it as its own step on
a Docker-capable runner: `./scripts/check_migrations.sh` from the repo root.

## Known intentional behaviours asserted by tests

- Archived projects remain reachable by explicit `project_id` queries
  (history/audit), hidden from default project lists via `status` filter.
- Default task status on create is `todo` (board column add passes explicit
  statuses).
- Team analytics roll-up covers members of projects the caller can see.
