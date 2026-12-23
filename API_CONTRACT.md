# TaskFlow — API Contract (authoritative)

Both the backend (`/backend`) and the frontend (`/frontend`) MUST follow this contract exactly.
If either side needs a deviation, it is recorded in that side's `DEVIATIONS.md` and must be reconciled at integration time.

## Conventions
- Base URL: `http://localhost:8000` in dev (browser talks to backend directly; CORS enabled for `http://localhost:3000`).
- All JSON field names are **snake_case**. Dates are ISO-8601 UTC strings (e.g. `2026-12-03T13:00:00Z`). `due_date`, `start_date`, `deadline` are `YYYY-MM-DD` date strings.
- **Deadline/overdue semantics are UTC-day based**: "today" for the `overdue` filter, the analytics overdue counts, and the notification scan is the current **UTC** calendar date, and the frontend compares against the same UTC day (audit-8 P2-1). A task due `D` becomes overdue when the UTC date passes `D`.
- Auth: `Authorization: Bearer <access_token>` header. Access token TTL 30 min, refresh token TTL 7 days. The refresh token also rides an **httpOnly `taskflow_rt` cookie** (`SameSite=Lax`, set on register/login/refresh, cleared on logout) so it sits outside JS reach at rest; app and API must share a registrable domain for the cookie to ride cross-origin fetches. Logout invalidates the refresh token server-side (Redis when `REDIS_URL` set, in-memory otherwise).
- Errors: standard FastAPI shape `{"detail": ...}` with appropriate HTTP status (401 unauthenticated, 403 forbidden, 404 not found, 409 conflict, 422 validation, 429 rate limit).
- List endpoints that paginate accept `page` (1-based, default 1) and `page_size` (default 20, max 100) and return:
  `{"items": [...], "total": <int>, "page": <int>, "page_size": <int>}`.
- Rate limiting: auth endpoints 10 req/min/IP; write endpoints 120 req/min/user;
  read endpoints (`GET /api/*`, except `/api/health`) 600 req/min/user. Return 429.
- Text caps: task/project/team descriptions 65 536 chars; comment content
  10 000; task titles 255; project names 160; team names 120; usernames
  3–60. Overlong values → 422.

## Enums
- Task status: `backlog`, `todo`, `in_progress`, `in_review`, `completed`
- Task/Project priority: `low`, `medium`, `high`, `urgent`
- Project status: `active`, `completed`, `archived`
- Roles (teams and projects): `owner`, `admin`, `member`, `viewer`
- Notification type: `assignment`, `deadline`, `overdue`, `comment`, `invitation`, `status_change`, `mention`
- ActivityLog action strings: `project.created|updated|deleted|archived|unarchived`, `task.created|updated|deleted|status_changed|moved|assigned|unassigned`, `comment.added|updated|deleted`, `attachment.uploaded|deleted`, `member.invited|removed|role_changed`, `team.created|updated|deleted`

## Archived projects are read-only (Batch 6)

A project with `status='archived'` accepts reads but rejects every write to
its tasks (create/update/status/assign/move/delete), comments (create/edit/
delete) and attachments (upload/delete) with **409** — detail: `"This
project is archived — unarchive it to make changes."` The check runs after
RBAC, so non-members still get 403 (no archived-state leak). Unarchiving
restores writes immediately.

## User object
```json
{"id": 1, "username": "alice", "email": "alice@example.com", "avatar_url": null,
  "is_verified": false, "is_admin": false, "created_at": "...", "updated_at": "..."}
```

## Auth
- `POST /api/auth/register` `{email, username, password}` → 201 `{user, access_token, refresh_token}` + `taskflow_rt` cookie. Password ≥ 8 chars and not in a common-password denylist (422 otherwise). A duplicate email or username returns the **same 201 body** and resends the verification mail — no account-existence oracle — but the session is only issued when the password matches (create-or-login, pentest #411); a mismatch is the same 401 login returns. Sends verification email (dev mode logs to console).
- `POST /api/auth/login` `{email, password}` → `{user, access_token, refresh_token}` + `taskflow_rt` cookie. Wrong credentials → 401; five consecutive failures lock the account for 15 min → 423. (Login allowed while `is_verified` is false.)
- `POST /api/auth/logout` (auth) `{refresh_token}` → `{"ok": true}`; clears the `taskflow_rt` cookie. The cookie is read first when present.
- `POST /api/auth/refresh` (`{refresh_token}` body **or** cookie — the body wins when present, the cookie carries browsers whose store lost the token on reload) → `{access_token, refresh_token}` + rotated `taskflow_rt` cookie. Neither carriage → 401.
- `POST /api/auth/forgot-password` `{email}` → `{"ok": true}` (always 200). Also returns `{"debug_token": "<token>"}` **only when `DEBUG=true`** — used by tests/e2e.
- `POST /api/auth/reset-password` `{token, password}` → `{"ok": true}`; bad/expired token → 400.
- `GET /api/auth/verify-email?token=<t>` → `{"ok": true, "email": ...}`; sets `is_verified=true`.
- `GET /api/auth/me` (auth) → user.
- `PATCH /api/auth/me` (auth, Batch 6) `{username?, avatar_url?}` → user. Username follows the registration rules (3–60 chars, lowercased); clash with another account → 409. `avatar_url: null` clears; >500 chars → 422. Both fields missing → 422.
- `POST /api/auth/resend-verification` (auth, Batch 6) → `{"ok": true}` always (no user enumeration). Verified users are a no-op; unverified users get a fresh single-use hashed token + email (same 24 h expiry as registration). The auth rate limit applies.

Token emails: verification and reset tokens are single-use, 24 h expiry, stored hashed.

## Admin (platform administration)
Every route below requires `users.is_admin = true` — 403 `Admin access required` for a signed-in non-admin, 401 when anonymous. The flag is orthogonal to team/project roles: promoting changes the administration surface and nothing inside a project. The administration account is seeded at API startup from `ADMIN_EMAIL` / `ADMIN_USERNAME` / `ADMIN_PASSWORD` (defaults `admin@taskflow.local` / `admin`); the seed is idempotent and on later boots only repairs the flag.

- `GET /api/admin/overview` → `{counts: {users, projects, tasks, teams, comments}, locked_accounts, unverified_accounts, signups: [{date, count}]}`; `signups` carries one entry per day for the last 14 days.
- `GET /api/admin/users` `?q=&page=&page_size=&sort=&order=` → paginated envelope; `q` matches username or email case-insensitively; `sort` ∈ `created_at | username | email` (default `created_at`), `order` ∈ `asc | desc` (default `asc`); `id` breaks ties so pages never overlap.
- Admin user object: `{id, username, email, avatar_url, is_admin, is_verified, failed_logins, locked_until, closed_at, created_at}`.
- `PATCH /api/admin/users/{id}` `{is_admin}` → the updated admin user. Demoting yourself → 422 `You cannot remove your own admin access`.
- `POST /api/admin/users/{id}/unlock` → the updated admin user with `failed_logins = 0` and `locked_until = null` (releases the login lockout early).
- `POST /api/admin/users/{id}/close` → the updated admin user with `closed_at` set. While closed the account refuses login (403 `This account is closed`) and every live access/refresh token is rejected (401); closing yourself → 422.
- `POST /api/admin/users/{id}/reopen` → the updated admin user with `closed_at = null`.
- `POST /api/admin/users/{id}/password-reset` → `{"ok": true}`: bumps `token_epoch` (every live session dies at once) and mails a fresh single-use reset link.
- `POST /api/admin/users/{id}/resend-verification` → `{"ok": true}`; a no-op for already-verified accounts (same shape, no enumeration).
- `DELETE /api/admin/users/{id}` → `{"ok": true}`: hard delete; the schema cascades everything the account owns (projects, teams, memberships, comments, notifications, tokens). Deleting yourself → 422.

## Projects
Project object:
```json
{"id": 1, "name": "...", "description": "...", "owner_id": 1, "team_id": null,
 "status": "active", "priority": "medium", "start_date": "2026-12-01", "deadline": "2027-01-15",
 "created_at": "...", "updated_at": "...",
 "progress": 0.42, "task_count": 12, "completed_task_count": 5,
 "members": [{"user_id": 1, "username": "alice", "avatar_url": null, "role": "owner"}]}
```
`progress` = completed_task_count / task_count (float 0..1, 0 if no tasks).

- `GET /api/projects` — filters: `status`, `priority`, `team_id`, `q` (name/description), `page`, `page_size`. Returns paginated projects visible to caller.
- `POST /api/projects` `{name, description?, priority?, start_date?, deadline?, team_id?}` → 201 project (creator becomes `owner` in `project_members`).
- `GET /api/projects/{id}` → project (403 if no access).
- `PUT /api/projects/{id}` — same fields as POST plus `status`. Requires admin+ (owner can always). `status: "archived"` is rejected with 422 — archiving is only available via the `/archive` endpoint below (it records `previous_status` and logs `project.archived`).
- `DELETE /api/projects/{id}` — owner only (admins get 403; see DEVIATIONS #5). Cascades tasks/comments/attachments.
- `POST /api/projects/{id}/archive` `{archived: true|false}` → project with status `archived`, or back to its pre-archive status (`previous_status`, default `active`) on restore.
- `POST /api/projects/{id}/members` `{email, role}` → project; adds an **existing** user by email (404 if the email has no account — pending invitations for account-less people are not supported, see DEVIATIONS #19), sends `invitation` notification. `DELETE /api/projects/{id}/members/{user_id}` → `{"ok": true}`. `PATCH /api/projects/{id}/members/{user_id}` `{role}` → project.
- `GET /api/projects/{id}/activity` (auth) → paginated ActivityLog objects for that project.

## Tasks
Task object:
```json
{"id": 1, "project_id": 1, "title": "...", "description": "...",
 "status": "todo", "priority": "high", "due_date": "2026-12-10",
 "assigned_user_id": 2,
 "assignee": {"id": 2, "username": "bob", "avatar_url": null},
 "tags": ["design", "api"], "position": 1000.0,
 "created_at": "...", "updated_at": "...", "completed_at": null,
 "comment_count": 3, "attachment_count": 1}
```

- `GET /api/projects/{id}/tasks` (auth) → `{"items": [task, ...]}` — **all** tasks of the project, ordered by `status` column order then `position` asc (used by the Kanban board; not paginated).
- `GET /api/tasks` — paginated + filters: `q` (full-text on title+description), `project_id`, `assignee_id` (use `none` for unassigned), `status` (csv), `priority` (csv), `due_before`, `due_after`, `overdue` (bool — `due_date` strictly before the current UTC date), `tag`, `sort` = `created_at|updated_at|due_date|priority|position|title` (default `created_at`), `order` = `asc|desc` (default `desc`).
- `POST /api/tasks` `{project_id, title, description?, status?, priority?, due_date?, assigned_user_id?, tags?}` → 201 task. `tags` is a list of tag-name strings (upserted; case-insensitive). Requires `member`+ on project. Assigning sends `assignment` notification.
- `GET /api/tasks/{id}` → task.
- `PUT /api/tasks/{id}` — any subset of `{title, description, status, priority, due_date, assigned_user_id, tags}`. Status→completed sets `completed_at`; status changed away from completed clears it. Sends `status_change` notification to assignee when status changes, `assignment` when assignee changes.
- `DELETE /api/tasks/{id}` — member+ (can delete own-created/assigned; admin+ any).
- `PATCH /api/tasks/{id}/status` `{status}` → task.
- `PATCH /api/tasks/{id}/assign` `{user_id: <int|null>}` → task (null = unassign). Assignee must be a project member.
- `PATCH /api/tasks/{id}/move` `{status, position}` → task. Kanban drag/drop: client sends new column + float `position` (midpoint between neighbors; see Kanban). Persists and broadcasts over WS.
- `POST /api/tasks/{id}/duplicate` (auth, Batch 6) → 201 task. `member`+. Copies title (append `" (copy)"`, truncated to fit 255), description, priority, due_date, tags, status; the assignee is kept only if still a project member. The copy lands at the end of the same column (existing advisory-lock machinery). Comments/attachments/subtasks are NOT copied. Logs `task.created` with `duplicated_from` in metadata.
- Subtasks (Batch 6) — per-task checklist items:
```json
{"id": 1, "task_id": 5, "title": "Write migration", "done": false, "position": 1000.0, "created_at": "..."}
```
  - `GET /api/tasks/{id}/subtasks` → `{"items": [subtask, ...]}` ordered by `position` asc, then `id`. Read access to the project.
  - `POST /api/tasks/{id}/subtasks` `{title}` → 201 subtask. `member`+; title 1–255 (stripped); `position` = max+1000 in the task's subtask set (1000 if none).
  - `PATCH /api/tasks/{id}/subtasks/{subtask_id}` `{title?, done?}` → subtask. `member`+; 404 if the subtask belongs to another task.
  - `DELETE /api/tasks/{id}/subtasks/{subtask_id}` → `{"ok": true}`. `member`+.
  - Archived-project rule applies (writes → 409). No WS events for subtasks.

## Tags
- `GET /api/projects/{id}/tags` → `{"items": [{"id": 1, "name": "design"}, ...]}`
- `GET /api/tags` (auth, Batch 6) → `{"items": [tag, ...]}` of every tag used in tasks of projects the caller can access, deduped by name. Optional `?project_id=` narrows to one project (403 if not accessible, 404 if unknown).

## Teams
Team object:
```json
{"id": 1, "name": "...", "description": null, "owner_id": 1, "created_at": "...",
 "members": [{"user_id": 1, "username": "alice", "email": "a@x.com", "avatar_url": null,
              "role": "owner", "joined_at": "..."}]}
```
- `GET /api/teams` (auth) → paginated teams the caller belongs to.
- `POST /api/teams` `{name, description?, members?: [{"email": "...", "role": "member"}]}` → 201 team. Creator becomes `owner`. Initial members must already have accounts (404 on unknown emails; no pending-invitation flow — DEVIATIONS #19). Notification sent per added member.
- `GET /api/teams/{id}` → team. `PUT /api/teams/{id}` `{name?, description?}` — partial update, at least one field required (422 on empty body), `description: null` clears the blurb (admin+). `DELETE /api/teams/{id}` (owner).
- `POST /api/teams/{id}/members` `{email, role}` → team (admin+; sends `invitation` notification; 409 if already member; 404 if email unknown).
- `PATCH /api/teams/{id}/members/{user_id}` `{role}` → team (admin+; cannot change owner's role).
- `DELETE /api/teams/{id}/members/{user_id}` → `{"ok": true}` (admin+ or self-leave; owner cannot leave).

## Comments
Comment object: `{"id": 1, "task_id": 5, "user_id": 2, "author": {"id": 2, "username": "bob", "avatar_url": null}, "content": "...", "created_at": "...", "edited_at": null}` — `edited_at` is ISO-8601 UTC once the comment has been edited, `null` otherwise (Batch 6).
- `GET /api/tasks/{id}/comments` → paginated (asc by created_at).
- `POST /api/tasks/{id}/comments` `{content}` → 201 comment (member+ on project). Notifies task assignee + other commenters (not self).
- `PUT /api/comments/{id}` `{content}` (auth, Batch 6) → updated comment. Same ladder as delete: author OR project admin+. Validation identical to create. Sets `edited_at`, re-parses `@mentions` (notifies newly mentioned users, excluding the editor), logs `comment.updated`, and broadcasts `comment.updated` over WS.
- `DELETE /api/comments/{id}` → `{"ok": true}` (author or project admin+).

## Notifications
Notification object: `{"id": 1, "title": "Task assigned", "message": "Bob assigned 'Fix login' to you", "type": "assignment", "link": "/projects/1/tasks/5", "is_read": false, "created_at": "..."}`
- `GET /api/notifications` — filters: `unread_only` (bool), `type` (csv of notification types, e.g. `?type=comment,mention`; unknown/empty values → 422 — Batch 6), `page`, `page_size`. Response is the pagination envelope **plus** `"unread_count": <int>` (unfiltered by `type`/`unread_only`).
- `PATCH /api/notifications/{id}/read` → notification. `PATCH /api/notifications/read-all` → `{"ok": true, "updated": <int>}`. `DELETE /api/notifications/{id}` → `{"ok": true}`.

## Attachments
Attachment object: `{"id": 1, "task_id": 5, "uploaded_by": 2, "uploader": {"id": 2, "username": "bob"}, "filename": "spec.pdf", "mime_type": "application/pdf", "file_size": 12345, "created_at": "..."}`
- `GET /api/tasks/{id}/attachments` → `{"items": [...]}`.
- `POST /api/tasks/{id}/attachments` multipart, field `file` → 201 attachment. Max 10 MiB; allow-list: pdf, png, jpg, jpeg, gif, webp, txt, md, csv, json, zip, docx, xlsx. Violations → 415/413. Files stored under `MEDIA_DIR`, served only via download (Content-Disposition attachment).
- `GET /api/attachments/{id}/download` → binary file.
- `DELETE /api/attachments/{id}` → `{"ok": true}` (uploader or admin+).

## Activity
- `GET /api/activity` (auth) — filters `project_id?`, `task_id?` (Batch 6; missing/inaccessible task → 404), `limit` (default 20). Returns `{"items": [activity_log, ...]}` newest first.
ActivityLog object: `{"id": 1, "user_id": 2, "actor": {"id": 2, "username": "bob"}, "project_id": 1, "task_id": 5, "action": "task.status_changed", "metadata": {"from": "todo", "to": "in_progress"}, "created_at": "..."}`

## Analytics (scoped to projects the caller can access)
- `GET /api/analytics/overview` →
```json
{"total_projects": 4, "active_tasks": 18, "completed_tasks": 32, "overdue_tasks": 3,
 "upcoming_deadlines": [{"task_id": 5, "title": "...", "due_date": "2026-12-06",
   "project_id": 1, "project_name": "...", "assignee": {"id": 2, "username": "bob"}}],
 "recent_activity": [ <ActivityLog, newest first, up to 10> ],
 "tasks_completed_last_7_days": 5,
 "tasks_completed_last_30_days": 21,
 "avg_completion_hours": 41.5,
 "completion_rate": 0.64}
```
- `GET /api/analytics/tasks` →
```json
{"completed_per_week": [{"week_start": "2026-11-30", "count": 4}, ...],   // last 12 weeks, zero-filled
 "created_per_status": [{"status": "completed", "count": 32}, ...],
 "tasks_by_priority": [{"priority": "high", "count": 9}, ...],
 "overdue_percentage": 0.08,
 "avg_completion_hours": 41.5,
 "total_created_last_30_days": 30, "total_completed_last_30_days": 21}
```
- `GET /api/analytics/projects` →
```json
{"items": [{"project_id": 1, "name": "...", "status": "active",
  "total_tasks": 12, "completed_tasks": 5,
  "completion_percentage": 0.42, "overdue_percentage": 0.17, "deadline": "2027-01-15"}]}
```
- `GET /api/analytics/team` →
```json
{"members": [{"user_id": 2, "username": "bob", "tasks_assigned": 10,
   "tasks_completed": 6, "overdue": 1, "avg_completion_hours": 33.0}],
 "team_avg_completion_hours": 40.2,
 "completed_per_user_per_week": [{"week_start": "2026-11-30", "per_user": {"2": 3, "4": 1}}, ...]}
```

## WebSocket
- Endpoint: `ws://localhost:8000/ws?token=<access_token>` (JWT query param; invalid → close code 4401).
- Client → server: `{"type": "ping"}` → server replies `{"type": "pong"}`.
- Server → client events (payload objects identical to REST shapes):
```json
{"type": "task.created",   "project_id": 1, "payload": <task>,  "timestamp": "..."}
{"type": "task.updated",   "project_id": 1, "payload": <task>,  "timestamp": "..."}
{"type": "task.moved",     "project_id": 1, "payload": <task>,  "timestamp": "..."}
{"type": "task.deleted",   "project_id": 1, "payload": {"task_id": 5}, "timestamp": "..."}
{"type": "project.updated","project_id": 1, "payload": <project>, "timestamp": "..."}
{"type": "comment.new",    "project_id": 1, "payload": <comment>, "timestamp": "..."}
{"type": "comment.updated","project_id": 1, "payload": <comment with edited_at set>, "timestamp": "..."}  // Batch 6
{"type": "notification.new","project_id": null, "payload": <notification>, "timestamp": "..."}
{"type": "notification.updated","project_id": null, "payload": <notification with is_read: true>, "timestamp": "..."}
{"type": "notification.deleted","project_id": null, "payload": {"notification_id": 5}, "timestamp": "..."}
```
Directed events (`project_id: null`) are delivered only to the target user's sockets. `notification.updated` fires on mark-read/mark-all-read (one per affected row, full notification object); `notification.deleted` fires on hard delete and soft-dismiss alike (the row leaves the list endpoint either way). Shutdown drains pending outbox dispatches for up to 5 s before cancelling the remainder.
- Delivery scope: project events go to every connected user who can access that project; `notification.new` only to its target user.

## RBAC (enforced on EVERY backend route and WS scope)
- Access to a project = owner of project, OR row in `project_members`, OR member of `project.team` (team-derived role = team role).
- Effective project role: project owner → `owner`; else explicit `project_members.role`; else team-derived role.
- `viewer`: read-only everywhere (no task create/edit/move/assign, no comments, no uploads).
- `member`: create/edit tasks (create + edit allowed), comment, upload/delete own attachments, move, assign to self or others; cannot edit/delete the project or manage members.
- `admin`: everything of `member` + edit project, delete any task, delete any comment/attachment, manage project members.
- `owner`: everything incl. delete project/archive, transfer/role changes.
- Teams: `owner` full; `admin` manage members/roles; `member` read + participate in linked projects; `viewer` read.
- Tasks may only be assigned to project members (backend returns 400 otherwise).

## Kanban ordering rule
`position` is a float, ascending inside each column. On drop the client computes
`position = (before.position + after.position) / 2` (or `first - 100` / `last + 100` at edges) and calls `PATCH /api/tasks/{id}/move {status, position}`. The server treats the client float as a **slot hint**: under a per-`(project, status)` advisory lock it recomputes the persisted position from the destination column's real neighbours (midpoint; `first - 1000` / `last + 1000` at edges) and renormalizes the column when gaps collapse below 1e-6, so the response's `position` can differ from the hint while ordering matches the drop intent. Initial tasks get `position = max(position) + 1000` in the target column, assigned under the same lock.

## Database extras (beyond the spec's table list — allowed)
`project_members(project_id, user_id, role, added_at)`, `tags(id, name, created_at)` + `task_tags(task_id, tag_id)`, `tokens(id, user_id, token_hash, type[verification|password_reset], expires_at, used_at)`, plus `tasks.position REAL NOT NULL DEFAULT 0`, `tasks.completed_at`, `projects.team_id FK`, `notifications.type`, `notifications.link`, `attachments.mime_type`, `users.is_verified`, `users.is_admin`.
