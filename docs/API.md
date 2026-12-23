# TaskFlow API reference

Base URL: `http://localhost:8000/api` — interactive docs at `/docs` (open in
`DEBUG`; behind a bearer token otherwise, with `?token=` as the query-param
carriage so Swagger UI keeps working).
The byte-exact JSON contract lives in [`../API_CONTRACT.md`](../API_CONTRACT.md);
this page is the navigable summary. All timestamps are ISO-8601 UTC; all keys
snake_case; list endpoints return `{ items, total, page, page_size }`.

Authentication: `Authorization: Bearer <access_token>` (JWT, 30 min). The
refresh token also rides an httpOnly `taskflow_rt` cookie (`SameSite=Lax`,
set on register/login/refresh, cleared on logout) so it sits outside JS
reach at rest; the JSON body keeps carrying it for non-browser clients.
Refresh tokens rotate on every `POST /auth/refresh` and are revoked on
logout. Five consecutive failed logins lock the account for
`LOGIN_LOCK_MINUTES` (default 15): `POST /auth/login` then answers 423
until the window passes, and a successful login clears the counter.
Passwords ≥ 8 chars and outside a common-password denylist; a duplicate
register returns the same body as a fresh one (no existence oracle).

## Auth `/api/auth`

| Method | Path | Notes |
|---|---|---|
| POST | `/register` → 201 | `{email, username, password}` → `{user, access_token, refresh_token}` (+`debug_verification_token` when `DEBUG`) |
| POST | `/login` | same session payload; 401 on bad credentials |
| POST | `/logout` | `{refresh_token}` revokes it |
| POST | `/refresh` | `{refresh_token}` → new pair; reuse of rotated token → 401 |
| POST | `/forgot-password` | always 200 (no user enumeration); `debug_token` when `DEBUG` |
| POST | `/reset-password` | `{token, password}`; single-use tokens |
| POST | `/change-password` | auth; `{current_password, new_password}` → fresh token pair (epoch bump revokes all other sessions); 403 wrong current, 422 policy on new |
| GET | `/verify-email?token=` | marks verified; single-use; 400 if used/expired |
| GET | `/me` | current user |
| PATCH | `/me` | `{username?, avatar_url?}` (Batch 6); 409 username clash |
| POST | `/resend-verification` | always 200; re-issues the verification email when unverified |

## Projects `/api/projects`

| Method | Path | Notes |
|---|---|---|
| GET | `/` | filters: `status` (`active`/`completed`/`archived`), `priority`, `team_id`, `q`, paging |
| POST | `/` → 201 | `{name, description?, priority?, start_date?, deadline?, team_id?}`; creator becomes `owner` |
| GET/PUT/DELETE | `/{id}` | RBAC: viewer / member+ / owner-only delete |
| POST | `/{id}/archive` | `{archived: bool}` toggles the `archived` status |
| POST | `/{id}/members` → 201 | `{email, role}`; admin+ only; 404 unknown email, 409 duplicate |
| PATCH | `/{id}/members/{user_id}` | change role (owner row immutable → 400) |
| DELETE | `/{id}/members/{user_id}` | remove member |
| GET | `/{id}/tasks` | full board, sorted by status-column order, then `position` (no paging) |
| GET | `/{id}/tags` | tags used in the project |
| GET | `/api/tags` | all tags used across accessible projects (Batch 6); optional `?project_id=` |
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
| POST | `/{id}/duplicate` | 201 copy (Batch 6): same column end, assignee kept only if still a member |
| GET/POST | `/{id}/subtasks` | checklist items (Batch 6); POST `{title}` → 201 |
| PATCH/DELETE | `/{id}/subtasks/{subtask_id}` | `{title?, done?}` / remove (Batch 6) |

Statuses: `backlog · todo · in_progress · in_review · completed`.
Priorities: `low · medium · high · urgent`.

Writes to tasks of an **archived** project return 409 until it is unarchived
(Batch 6; same for comments and attachments below).

## Comments `/api/tasks/{id}/comments` · `/api/comments/{id}`

Create → 201; `@username` in `content` produces `mention` notifications;
participants get `comment` notifications (authors never notify themselves).
`PUT /api/comments/{id}` edits a comment (author or project admin+; Batch 6):
sets `edited_at`, re-parses mentions, broadcasts `comment.updated`.

## Notifications `/api/notifications`

List (paged, `unread_only`, `type` csv filter — Batch 6, plus `unread_count`
in the envelope),
`PATCH /{id}/read`, `PATCH /read-all`, `DELETE /{id}`. Types: `assignment`,
`deadline`, `overdue`, `comment`, `invitation`, `status_change`, `mention`.
Deadline/overdue notifications are materialized by an hourly in-process
scheduler sweep; the list endpoint is read-only (freshness comes from the
sweep, so a task can be up to ~1 h stale) — see
[DEVIATIONS](../backend/DEVIATIONS.md) #1.

## Attachments `/api/tasks/{id}/attachments` · `/api/attachments/{id}`

Multipart field `file`. 10 MiB cap (413), extension+MIME allow-list (415),
members+ may upload, viewers read. `GET /api/attachments/{id}/download`
streams the original bytes.

## Teams `/api/teams`

Create `{name, description?, members?: [{email, role}]}`; list is scoped to
membership; `PUT /api/teams/{id}` is a partial update — `{name?, description?}`,
at least one field required, `description: null` clears the blurb; member
add/patch/remove for admins+; delete owner-only. Team membership grants
`member` access to projects linked via `project.team_id`.

## Roles & project access

The effective project role resolves in one order
([`permissions.py`](../backend/app/services/permissions.py)): project owner →
explicit `project_members` row → the member role on `project.team`'s team.
A direct project row always wins over the team-derived one, so a project
`member` who is a team admin stays `member` for project-admin operations.
Role order: `owner` > `admin` > `member` > `viewer`.

Team membership is the cascade: any team member gains `member` access to
every project linked via `project.team_id` — reads, writes, and project-admin
operations for team admins — with no project invite, and loses all of it the
moment the membership is removed.

Task writes split into tiers on one object: `PUT` (update) is open to any
project member; `DELETE` is restricted to the creator or project admin+ —
the assignee half of the old rule let a member self-assign someone else's
task to gain delete rights over it, so it is gone.

Error paths check the target row before the requester's role: patching or
removing the project owner row answers 400 for every role, never 403-vs-400
by rank (pentest #377). A request that fails for reasons of the requester's
own rank still answers 403.

## Analytics `/api/analytics`

`overview` · `tasks` · `projects` · `team` — always scoped to projects the
caller can access. Team roll-up covers every member of those projects.

## Activity `/api/activity` and `/api/projects/{id}/activity`

Append-only audit of mutations: `user_id`, `actor`, `project_id`, `task_id`,
`action` (e.g. `task.created`), `metadata`, `created_at`. The global feed
accepts `project_id` and `task_id` filters (Batch 6) plus `limit`.

## WebSocket `ws://localhost:8000/ws?token=<access_token>`

The token also rides in an `Authorization: Bearer` header for non-browser
clients; `?token=` stays because the browser WebSocket API cannot set request
headers. An invalid or expired token is accepted and then closed with code
4401 — a pre-accept 403 would surface as 1006 and could not be keyed on.

Server pushes `{type, project_id?, payload}` events: `task.created`,
`task.updated`, `task.moved`, `task.deleted`, `project.updated`,
`comment.new`, `comment.updated`, `notification.new`,
`notification.updated`, `notification.deleted` (directed events via internal
`_user_id`).
Client sends `{"type":"ping"}`; server replies `pong`. Socket scopes are the
project ids the client can access — re-resolved every 30 s and on every
frame, so membership changes propagate to open sockets without a reconnect
([DEVIATIONS](../backend/DEVIATIONS.md) #13).

## Kanban ordering rule

`position` is a float. The client sends its computed midpoint as a **slot
hint**; the server recomputes the persisted position from the destination
column's real neighbours under a per-`(project, status)` advisory lock
(midpoint; `first − 1000` / `last + 1000` at edges) and renormalizes the
column when gaps collapse — so the response's `position` can differ from the
hint while the ordering matches the drop intent. Full rule in
[`API_CONTRACT.md`](../API_CONTRACT.md) §Kanban ordering rule.
