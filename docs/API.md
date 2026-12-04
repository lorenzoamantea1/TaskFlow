# TaskFlow API reference

Base URL: `http://localhost:8000/api` — interactive docs at `/docs`.
The byte-exact JSON contract lives in [`../API_CONTRACT.md`](../API_CONTRACT.md);
this page is the navigable summary. All timestamps are ISO-8601 UTC; all keys
snake_case; list endpoints return `{ items, total, page, page_size }`.

Authentication: `Authorization: Bearer <access_token>` (JWT, 30 min). Refresh
tokens rotate on every `POST /auth/refresh` and are revoked on logout.

## Auth `/api/auth`

| Method | Path | Notes |
|---|---|---|
| POST | `/register` → 201 | `{email, username, password}` → `{user, access_token, refresh_token}` (+`debug_verification_token` when `DEBUG`) |
| POST | `/login` | same session payload; 401 on bad credentials |
| POST | `/logout` | `{refresh_token}` revokes it |
| POST | `/refresh` | `{refresh_token}` → new pair; reuse of rotated token → 401 |
| POST | `/forgot-password` | always 200 (no user enumeration); `debug_token` when `DEBUG` |
| POST | `/reset-password` | `{token, password}`; single-use tokens |
| GET | `/verify-email?token=` | marks verified; single-use; 400 if used/expired |
| GET | `/me` | current user |

## Projects `/api/projects`

| Method | Path | Notes |
|---|---|---|
| GET | `/` | filters: `status` (`active`/`archived`), `priority`, `team_id`, `q`, paging |
| POST | `/` → 201 | `{name, description?, priority?, start_date?, deadline?, team_id?}`; creator becomes `owner` |
| GET/PUT/DELETE | `/{id}` | RBAC: viewer / member+ / owner-only delete |
| POST | `/{id}/archive` | `{archived: bool}` toggles the `archived` status |
| POST | `/{id}/members` → 201 | `{email, role}`; admin+ only; 404 unknown email, 409 duplicate |
| PATCH | `/{id}/members/{user_id}` | change role (owner row immutable → 400) |
| DELETE | `/{id}/members/{user_id}` | remove member |
| GET | `/{id}/tasks` | full board, sorted by `position` (no paging) |
| GET | `/{id}/tags` | tags used in the project |
| GET | `/{id}/activity` | paged activity log |

## Tasks `/api/tasks`

| Method | Path | Notes |
|---|---|---|
| GET | `/` | `project_id`, `q`, `status` (csv), `priority` (csv), `assignee_id` (id or `none`), `tag`, `due_before/after`, `overdue`, `sort` ∈ created_at/updated_at/due_date/priority/position/title, `order`, paging |
| POST | `/` → 201 | `{project_id, title, description?, status?=todo, priority?=medium, due_date?, assigned_user_id?, tags?}` |
| GET/PUT/DELETE | `/{id}` | RBAC through the project |
| PATCH | `/{id}/status` | `{status}`; sets/clears `completed_at` |
| PATCH | `/{id}/assign` | `{user_id|null}`; assignee must be a project member |
| PATCH | `/{id}/move` | `{status, position}` — Kanban drop (§ below) |

Statuses: `backlog · todo · in_progress · in_review · completed`.
Priorities: `low · medium · high · urgent`.

## Comments `/api/tasks/{id}/comments` · `/api/comments/{id}`

Create → 201; `@username` in `content` produces `mention` notifications;
participants get `comment` notifications (authors never notify themselves).

## Notifications `/api/notifications`

List (paged, `unread_only`, plus `unread_count` in the envelope),
`PATCH /{id}/read`, `PATCH /read-all`, `DELETE /{id}`. Types: `assignment`,
`deadline`, `overdue`, `comment`, `invitation`, `status_change`, `mention`.
Deadline/overdue notifications are generated lazily on list (see
[DEVIATIONS](../backend/DEVIATIONS.md)).

## Attachments `/api/tasks/{id}/attachments` · `/api/attachments/{id}`

Multipart field `file`. 10 MiB cap (413), extension+MIME allow-list (415),
members+ may upload, viewers read. `GET /api/attachments/{id}/download`
streams the original bytes.

## Teams `/api/teams`

Create `{name, members?: [{email, role}]}`; list is scoped to membership;
member add/patch/remove for admins+; delete owner-only. Team membership
grants `member` access to projects linked via `project.team_id`.

## Analytics `/api/analytics`

`overview` · `tasks` · `projects` · `team` — always scoped to projects the
caller can access. Team roll-up covers every member of those projects.

## Activity `/api/activity` and `/api/projects/{id}/activity`

Append-only audit of mutations: `user_id`, `actor`, `project_id`, `task_id`,
`action` (e.g. `task.created`), `metadata`, `created_at`.

## WebSocket `ws://localhost:8000/ws?token=<access_token>`

Server pushes `{type, project_id?, payload}` events: `task.created`,
`task.updated`, `task.moved`, `task.deleted`, `project.updated`,
`comment.created`, `notification.new` (directed via internal `_user_id`).
Client sends `{"type":"ping"}`; server replies `pong`. Socket scopes are the
project ids visible at connect time.

## Kanban ordering rule

`position` is a float. Drop between neighbours → midpoint; below last →
`last + 100`; above first → `first − 100`; empty column → `1000`.
