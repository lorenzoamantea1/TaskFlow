# Changelog

All notable changes to TaskFlow. Built against the spec in `TASKFLOW.md` and
the pinned wire format in `API_CONTRACT.md`.

## [0.1.2] — 2026-12-04

Interface redesign.

### Changed
- Design system rebuilt on tokens: neutral ink palette (stock Tailwind slate /
  indigo ramps re-mapped in `globals.css` via Tailwind 4 `@theme`), IBM Plex
  Sans typography with Plex Mono tabular figures for counts and dates, flat
  card surfaces (elevation reserved for modals and toasts), ink primary
  buttons, quieter status/priority/role badges (functional colour only).
- Landing page accents neutralised; feature tiles no longer colour-tinted.
- `dueLabel` pluralisation: “1 day overdue”.

### Added
- `/search` page wired to the topbar search (it previously 404ed): full-text
  task search across all accessible projects, status filter chips, results
  grouped by project.

## [0.1.1] — 2026-12-04

Bug-fix release for issues reported while using the app over Tailscale.

### Fixed
- Backend: `GET /api/projects/{id}/tags` returned 500 (`NameError: Task` —
  missing model import in `tag_repo.tags_for_project`). Regression assertion
  added to the backend suite.
- Frontend: typing in modal inputs kept only the first character — the
  `Modal` auto-focus effect re-ran on every re-render (unstable `onClose`
  identity) and yanked focus back to the first field. The effect now runs only
  on open; auto-focus targets the first form field instead of the close (X)
  button.
- Frontend: kanban drag-and-drop moved the wrong task — or silently failed
  with “Nothing to move” on single-card columns. `useMoveTask` planned the
  move twice: `onMutate` rewrote the cache optimistically and `mutationFn`
  then re-planned against that mutated list, resolving `source.index` to a
  different task. Planning now happens once, before any cache write
  (regression tests for both symptoms added).
- Frontend: board/project views no longer fetch with `NaN` project ids during
  route transitions (queries disabled until the id is finite — stops
  `422 /api/projects/NaN/tasks` noise from aborted navigations).

## [0.1.0] — 2026-12-04

Initial delivery covering the full specification.

### Backend
- FastAPI + async SQLAlchemy + Pydantic v2 app; Alembic migration for the
  13-table schema (users, tokens, projects, project_members, teams,
  team_members, tasks, tags, task_tags, comments, notifications, attachments,
  activity_logs) with RBAC role ladder owner > admin > member > viewer.
- Auth: bcrypt, JWT access (30 min) + rotating refresh (7 d) with revocation,
  single-use hashed email-verification and password-reset tokens, debug token
  passthrough when `DEBUG=true`.
- Projects CRUD + archive toggle, member management, team linkage; owner-only
  delete (enforced server-side).
- Tasks: CRUD, global list with q/status/priority/assignee/tag/due/overdue
  filters, sorting, paging; status/assign endpoints; Kanban `move` with float
  midpoint ordering.
- Comments with `@mention` parsing; notification fan-out (assignment, comment,
  mention, invitation, status_change, deadline/overdue lazy scan).
- Attachments: multipart upload, extension+MIME allow-list, 10 MiB cap,
  RBAC-gated download, storage on `MEDIA_DIR` volume.
- Analytics: overview / tasks / projects / team roll-ups scoped to visible
  projects. Activity log on every mutation.
- WebSocket `/ws?token=` outbox fan-out per project + directed
  `notification.new`; per-IP/user rate limiting (10 auth / 120 write per min,
  Redis-backed when configured); structured request logging.

### Frontend
- Next.js 16 App Router (Turbopack, standalone output), React 19, Tailwind 4,
  TanStack Query + Zustand; light/dark/system theming pre-hydration safe.
- Pages: auth suite (register/login/forgot/reset/verify), dashboard, projects
  (+detail/members/settings/activity), drag-and-drop Kanban board with
  optimistic moves + filters, task detail (comments, attachments, properties),
  teams (+detail), notifications (filters + unread flows), analytics (4 chart
  types via Recharts), profile, settings.
- API client with typed contract, single-flight token refresh + retry,
  snake_case envelope handling; RBAC mirror utilities; WebSocket client with
  cache patching, ping/pong and exponential-backoff reconnect.

### Infrastructure
- `docker-compose.yml`: postgres 16 + redis 7 + backend + frontend; health
  checks; named volumes (`pgdata`, `redisdata`, `uploads`); host ports 5433 /
  6380 to coexist with an unrelated local project.
- `infrastructure/docker/backend.Dockerfile` and `frontend.Dockerfile`
  (multi-stage standalone, non-root, build-time `NEXT_PUBLIC_*` args).

### Quality
- Backend pytest suite: 41 tests (auth, RBAC matrix, CRUD/filters, moves,
  comments/notifications, teams, attachments, analytics, WS manager).
- Frontend vitest suite: 35 tests (kanban math, API client + fetch mock,
  WS cache events, component render, auth store, validation). eslint clean.
- `scripts/scenario.py`: §14 end-to-end walkthrough, 36/36 checks — verified
  against the live Docker stack, including two-session real-time fan-out and
  `docker compose down/up` data persistence.
