# Testing guide

Three complementary layers, all runnable from a clean checkout.

## 1 · Backend — pytest (55 tests)

```bash
cd backend && .venv/bin/python -m pytest tests/ -q
```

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

## 2 · Frontend — vitest (42 tests)

```bash
cd frontend && npm run test          # single run
npm run test:watch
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

## Known intentional behaviours asserted by tests

- Archived projects remain reachable by explicit `project_id` queries
  (history/audit), hidden from default project lists via `status` filter.
- Default task status on create is `todo` (board column add passes explicit
  statuses).
- Team analytics roll-up covers members of projects the caller can see.
