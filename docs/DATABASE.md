# Database schema

PostgreSQL 16, managed with Alembic (migration chain in
`backend/migrations/versions/`, oldest → head): `c94e0ede329f` creates the
base schema; `f72c43aa66c9` adds `activity_logs.team_id`,
`notifications.is_dismissed` and `users.token_epoch`; `3d8b2f9a1c64` shapes
the notification scan-dedup index; `a7c4e1f9d2b8` normalizes usernames + adds
notification indexes; `a7c2e9f41b83` adds the task search vector;
`b1d5e8f30a92` narrows the scan-dedup unique index to the `deadline`/`overdue`
types; `d6f8a1c37e92` (Batch 6) adds the `subtasks` table,
`comments.edited_at` and the `activity_logs(task_id)` /
`attachments(uploaded_by)` indexes; `e7b3c9a24d15` adds `teams.description`;
`c3f8a1e9d470` adds FK indexes, a token-expiry index and case-insensitive
tag uniqueness; `d8e4a2b6c931` adds `projects.previous_status` (the
unarchive restore behind `POST /projects/{id}/archive`); `ff158c8312c7`
adds the audit-5 performance indexes (`activity_logs.created_at`,
`tasks(project_id, created_at)`). Models live in `backend/app/models/`;
the async engine uses `psycopg` + `greenlet`.

## Tables

| Table | Purpose · key columns |
|---|---|
| `users` | id, email (unique), username (unique, stored lowercase since migration `a7c4e1f9d2b8`), password_hash (bcrypt), avatar_url, is_verified, token_epoch (bumped on password reset to revoke outstanding refresh tokens), created/updated_at |
| `tokens` | hashed single-use tokens for email verification & password reset only (type, `used_at`, `expires_at`); refresh tokens are stateless JWTs revoked via Redis/memory, not stored here |
| `projects` | id, name, description, owner_id → users, status (`active`/`completed`/`archived`), `previous_status` (what archiving remembered, migration `d8e4a2b6c931`), priority, start_date, deadline, team_id → teams (nullable), timestamps |
| `project_members` | project_id + user_id (unique pair), role ∈ owner/admin/member/viewer |
| `teams` | id, name, description (nullable), owner_id |
| `team_members` | team_id + user_id (unique pair), role ladder as above |
| `tasks` | id, project_id, title, description, status ∈ backlog/todo/in_progress/in_review/completed, priority, due_date, assigned_user_id, created_by_id, **position float** (Kanban order; server-recomputed under a per-column advisory lock, migration chain note in DEVIATIONS #18), `search_vector` (PostgreSQL-only generated tsvector + GIN index, migration `a7c2e9f41b83`; deliberately unmapped on the model — raw SQL fragments in `repositories/_search.py`), completed_at, timestamps |
| `tags` | id, name (unique) |
| `task_tags` | task_id + tag_id join |
| `comments` | id, task_id, user_id, content (plain text + Markdown-ish; `@username` mention parsing IS implemented — comment create extracts mentions and fans out `mention` notifications to project members, case-insensitive), **`edited_at`** (NULL until edited; Batch 6) |
| `notifications` | id, user_id, type, title, message, link, is_read, is_dismissed (soft-delete for regenerated deadline/overdue rows), created_at |
| `attachments` | id, task_id, uploaded_by, filename, file_path, file_size, mime_type |
| `subtasks` | id, task_id → tasks (CASCADE), title, done (bool), position (float, checklist order), created_at — Batch 6 per-task checklists |
| `activity_logs` | id, user_id, project_id (nullable on purpose for delete audit), team_id (no FK — audit rows survive team deletion), task_id, action, metadata (JSON; mapped as `extra` on the model), created_at |

## Indexes (migrated)

- `tasks(project_id, status, position)` — Kanban column loads;
  `tasks(assigned_user_id)`, `tasks(due_date)` — assignee + overdue scans;
  `tasks(search_vector)` GIN — full-text search (PostgreSQL, migration
  `a7c2e9f41b83`)
- `notifications(user_id, is_read)` — unread queries;
  `notifications(user_id, type)` + `notifications(user_id, is_dismissed,
  created_at)` — scan dedup + listing (migration `a7c4e1f9d2b8`)
- unique: `users(username)`, `users(email)`, `tags(name)` — later replaced by
  the case-insensitive `tags(lower(name))` (migration `c3f8a1e9d470`); unique pairs
  `project_members(project_id, user_id)`, `team_members(team_id, user_id)`;
  PARTIAL unique `notifications(user_id, type, link) WHERE type IN
  ('deadline', 'overdue')` — scan idempotency only, repeatable types
  (status_change, assignment, comment, mention, invitation) may repeat
  (migrations `3d8b2f9a1c64` → `b1d5e8f30a92`)
- `comments(task_id)`, `activity_logs(project_id, created_at)`,
  `activity_logs(team_id)`, `activity_logs(task_id)` (Batch 6 — per-task
  history), `activity_logs(user_id)`, `attachments(uploaded_by)` (Batch 6 —
  upload quota scans) — feed & audit queries
- `tokens(token_hash, type)`, `tokens(user_id)`, `tokens(expires_at)`
  (migration `c3f8a1e9d470`) — token lookups + expiry purge scans
- plus FK-support indexes on the join/child tables (`project_members`,
  `team_members`, `attachments`, `task_tags`, `subtasks(task_id)`,
  `projects(owner_id, status, team_id)`, `teams(owner_id)`,
  `comments(user_id)`, `tasks(created_by_id)`)

## Design notes

- **Soft archive**: projects toggle `status='archived'`; rows are never hidden
  by hard delete except explicit owner deletes (which cascade to tasks,
  comments, attachments, memberships).
- **Float ordering**: `tasks.position` midpoints make drags O(1) writes; no
  renumbering.
- **Audit survives cascades**: `project.deleted` rows log with
  `project_id=NULL` + the name in `metadata` so FK cascade cannot destroy the
  trail.
- **UTC everywhere**: every datetime column is naive UTC — `TIMESTAMP WITHOUT
  TIME ZONE` — and every value is written app-side by `utcnow()` (there are no
  SQL `now()`/`server_default` timestamps); datetimes serialize as ISO-8601
  `Z`, date-only fields as `YYYY-MM-DD` (audit-8 P3-1). Do not introduce
  server-generated timestamps: they would store server-local time into the
  naive-UTC columns.

## Tests substitute SQLite

`backend/tests/` runs the same SQLAlchemy models against in-memory SQLite
(StaticPool) — no Postgres needed for the unit suite; the Docker stack and the
scenario exercise real Postgres.
