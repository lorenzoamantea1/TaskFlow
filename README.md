# TaskFlow

A full-stack project-management app: projects, Kanban task boards, teams with
role-based access control, comments with @mentions, notifications, attachments,
activity trails and analytics — with real-time sync over WebSockets.

Built to the specification in [`TASKFLOW.md`](TASKFLOW.md); the exact JSON wire
format is pinned in [`API_CONTRACT.md`](API_CONTRACT.md).

## Screenshots

Every screen below is a live capture of the running stack (1440×900, light
theme, sample data).

### Landing page

![Landing page with hero pitch, mini kanban preview and feature grid](docs/screenshots/01-landing.png)

- Hero pitch with a mini-board preview and the *Create free account* / *Sign in* CTAs
- Feature grid summarising the core surfaces: kanban, teams & roles, live notifications
- Public marketing surface — signing in jumps straight into the app

### Dashboard

![Dashboard with stat cards, weekly completion chart, deadline list and activity feed](docs/screenshots/02-dashboard.png)

- Stat cards for projects, active tasks, completed-in-the-last-7-days and overdue
- *Completed per week* trend with 30-day completion rate and average cycle time
- *Upcoming deadlines* (next 7 days) plus the global recent-activity feed

### Kanban board

![Kanban board with status columns, filter bar and task cards carrying tags, priorities and due dates](docs/screenshots/03-board.png)

- One column per status, each with a live count and an *Add task* shortcut
- Cards carry tags, priority, assignee and due-date chips — overdue ones in red
- Filter bar (search, priority, assignee, tags, overdue-only) persisted in the URL
- Mouse drag *or* keyboard: focus a card, press Space, then the arrow keys

### Task detail

![Task detail page with description, subtasks, comments, attachments and a properties sidebar](docs/screenshots/04-task.png)

- Editable properties sidebar: status, priority, due date, assignee
- Subtask checklist, @mention comments and attachment upload on one page
- Timeline panel with created / updated / status history

### Analytics

![Analytics page with stat cards, completion trend, priority donut, status bars and throughput panel](docs/screenshots/05-analytics.png)

- Rolling 12-week completion trend plus created-vs-completed throughput
- *Tasks by priority* donut and *Tasks by status* pipeline bars
- Scope is role-aware: every chart reflects the projects you can see

| Layer     | Stack                                                        |
|-----------|--------------------------------------------------------------|
| Frontend  | Next.js 16 (App Router, Turbopack) · React 19 · TypeScript · Tailwind CSS 4 · TanStack Query · Zustand · @hello-pangea/dnd · Recharts |
| Backend   | FastAPI · SQLAlchemy 2 (async) · Pydantic 2 · Alembic · PostgreSQL 16 · Redis 7 (optional) |
| Real-time | WebSocket outbox fan-out per project (`/ws?token=`)          |
| Infra     | Docker Compose (postgres · redis · backend · frontend)       |
| Tests     | pytest (245) · vitest (508) · scripted end-to-end scenario (40 checks) |

## Quick start (Docker)

```bash
cp .env.example .env          # set SECRET_KEY + POSTGRES_PASSWORD (both mandatory)
docker compose up --build
```

`SECRET_KEY` and `POSTGRES_PASSWORD` are required — compose refuses to start
without them. The backend container is health-gated: the frontend only starts
once `GET /api/health` (which probes the database) passes.

- Frontend → <http://localhost:3000>
- API + docs → <http://localhost:8000/api> · Swagger at <http://localhost:8000/docs>
- Health → `GET /api/health`

With `DEBUG=true` in `.env`, email flows are surfaced directly: the register
response carries `debug_verification_token` and `POST /api/auth/forgot-password`
returns `debug_token`, so you can complete email verification and password
recovery without an SMTP server.

> ⚠️ **Public deployments:** keep `DEBUG=false` (the sample `.env.example`
> default). `DEBUG=true` exposes the password-reset token to unauthenticated
> callers — anyone could reset any account. Never use it on a public host.

## Local development (no containers for the app)

Prereqs: Python 3.13+, Node 20+, Docker (for Postgres/Redis only).

```bash
docker compose up -d postgres redis          # host ports 5433 / 6380

# backend
cd backend
python -m venv .venv && .venv/bin/pip install -r requirements.txt -r requirements-dev.txt
cp ../.env .env                              # point DATABASE_URL at localhost:5433, REDIS_URL at :6380
.venv/bin/alembic upgrade head
.venv/bin/uvicorn app.main:app --reload --port 8000

# frontend (new terminal)
cd frontend
npm install
npm run dev                                  # http://localhost:3000
```

## Testing

```bash
# Backend unit/integration (in-memory SQLite, no services needed)
cd backend && .venv/bin/python -m pytest tests/ -q

# Frontend unit/component tests
cd frontend && npm run test

# End-to-end scenario against a running API (needs DEBUG=true)
uv run --with httpx --with websockets scripts/scenario.py
```

The scenario drives the §14 walkthrough from the spec: register, verify,
projects, Kanban moves, comments/mentions, notifications, attachments,
analytics and two concurrent WebSocket sessions observing live fan-out.

## Access from other devices (LAN / Tailscale)

Compose binds **frontend :3000** and **API :8000** to `0.0.0.0`; Postgres and
Redis stay loopback-only (`127.0.0.1:5433` / `127.0.0.1:6380`). Nothing else
is needed on the server side — on Tailscale, find this machine's address with
`tailscale ip -4` (or the MagicDNS name, e.g. `http://archlinux:3000`) and
open it from any device in your tailnet.

The frontend bundle is built **without** baked `NEXT_PUBLIC_*` URLs: it calls
`<hostname you are browsing>:8000` at runtime (port 8000, `wss://` when the
page is HTTPS). The backend's CORS defaults to an origin regex that allows
loopback, the Tailscale range `100.64.0.0/10`, `*.ts.net` and short
MagicDNS names; override with `CORS_ORIGIN_REGEX` (set `^$` to lock down to
`CORS_ORIGINS` only). To pin a fixed public origin instead, set
`NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_WS_URL` in `.env` and rebuild the
frontend image.

For HTTPS instead of plain HTTP on the tailnet, `tailscale serve` can
terminate TLS on the `*.ts.net` name (point it at 127.0.0.1:3000 and proxy
`/api` + `/ws` to the backend, or just browse the tailnet IP on 3000/8000).

## Repository layout

```
backend/            FastAPI app, Alembic migrations, pytest suite
frontend/           Next.js App Router app, vitest suite
infrastructure/docker/  backend.Dockerfile · frontend.Dockerfile
scripts/scenario.py     end-to-end acceptance script
docs/               API · database · setup · testing · deployment · MCP · screenshots
API_CONTRACT.md     pinned JSON contract (snake_case, ISO-8601 UTC, page envelopes)
TASKFLOW.md         original product spec
```

The MCP server for AI agents lives in its own repository,
[`taskflow-mcp`](https://github.com/lorenzoamantea1/taskflow-mcp).

## Key behaviours

- **Auth** — JWT access (30 min) + rotating refresh (7 d) with revocation;
  email verification and password recovery tokens are single-use and hashed at
  rest. Logging out kills every outstanding session (token-epoch bump, even
  with a stale refresh token); profiles are editable in-app
  (`PATCH /api/auth/me`) with verification-email resend.
- **RBAC** — project/team roles `owner > admin > member > viewer`; enforced
  server-side per route and mirrored in the UI (`src/utils/rbac.ts`). Only the
  owner can delete a project or team; members can leave teams themselves.
- **Kanban** — drag-and-drop with float midpoint ordering (`position`), fully
  optimistic with rollback on error and an undo toast; moves fan out over
  WebSockets. Tasks can be duplicated (`POST /api/tasks/{id}/duplicate`) and
  carry checklist **subtasks**.
- **Archived projects are read-only** — every task/comment/attachment write
  returns 409 until the project is unarchived (DEVIATIONS #20).
- **Real-time** — every mutating handler commits through an outbox that
  dispatches typed events (`task.*`, `project.*`, `comment.new`,
  `comment.updated`, `notification.*`) only to sockets whose user can see the
  project.
- **Rate limiting** — fixed-window counters: 10 auth req/min/IP, 120 write
  req/min/user, 600 read req/min/user (Redis-backed when `REDIS_URL` is
  set, in-memory otherwise).
- **Members** — projects and teams add **existing users by email**; an
  unknown email is a 404. There are no pending invitations for people without
  accounts yet (they can register, then be added) — documented in
  [`backend/DEVIATIONS.md`](backend/DEVIATIONS.md) #19.
- **Audit + activity** — every mutation writes an `activity_logs` row; auth
  events and rate-limit hits are logged server-side. A global, filterable
  activity feed lives at `/activity`.
- **Navigation & UX** — `Cmd/Ctrl+K` command palette, bell popover with
  unread badge, server-side notification type filters, deep-linkable search
  (project/assignee/priority/date/overdue/sort), profile editing, and board
  filters persisted in the URL.
- **AI agents** — the stdio MCP server in the separate
  [`taskflow-mcp`](https://github.com/lorenzoamantea1/taskflow-mcp) repository
  exposes 22 TaskFlow tools (projects, Kanban moves, comments, subtasks,
  teams, activity, analytics) to Claude Desktop, Claude Code or any MCP
  client, with automatic re-authentication — see
  [`docs/MCP.md`](docs/MCP.md) and the in-app `/mcp` page.

See [`docs/`](docs/) for the API reference, schema, setup, testing, MCP and
deployment guides, and [`backend/DEVIATIONS.md`](backend/DEVIATIONS.md) for
documented deviations from the contract.

## License

[MIT](LICENSE) © 2026 Lorenzo Amantea. The [`taskflow-mcp`](mcp/) server in
this tree is likewise MIT-licensed (see [`mcp/LICENSE`](mcp/LICENSE)).
