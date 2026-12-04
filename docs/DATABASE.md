# Database schema

PostgreSQL 16, managed with Alembic (single initial migration,
`backend/migrations/versions/c94e0ede329f_initial_schema.py`). Models live in
`backend/app/models/`; the async engine uses `psycopg` + `greenlet`.

## Tables

| Table | Purpose · key columns |
|---|---|
| `users` | id, email (unique), username (unique), password_hash (bcrypt), avatar_url, is_verified, created/updated_at |
| `tokens` | multi-purpose hashed tokens: refresh (jti + revoked_at), email verification & password reset (type, single-use `used_at`, `expires_at`) |
| `projects` | id, name, description, owner_id → users, status (`active`/`archived`), priority, start_date, deadline, team_id → teams (nullable), timestamps |
| `project_members` | project_id + user_id (unique pair), role ∈ owner/admin/member/viewer |
| `teams` | id, name, owner_id |
| `team_members` | team_id + user_id (unique pair), role ladder as above |
| `tasks` | id, project_id, title, description, status ∈ backlog/todo/in_progress/in_review/completed, priority, due_date, assigned_user_id, **position float** (Kanban order), completed_at |
| `tags` | id, name (unique) |
| `task_tags` | task_id + tag_id join |
| `comments` | id, task_id, user_id, content (mentions parsed from `@username`) |
| `notifications` | id, user_id, type, title, message, link, is_read, created_at |
| `attachments` | id, task_id, uploaded_by, filename, stored_path, file_size, mime_type |
| `activity_logs` | id, user_id, project_id (nullable on purpose for delete audit), task_id, action, extra (JSON), created_at |

## Indexes (migrated)

- `tasks(project_id, position)` — Kanban column loads
- `tasks(assigned_user_id)`, `tasks(due_date)` — assignee + overdue scans
- `notifications(user_id, is_read)` — unread queries
- `comments(task_id, created_at)`, `activity_logs(project_id, created_at)`,
  `tokens(token_hash)` unique lookups.

## Design notes

- **Soft archive**: projects toggle `status='archived'`; rows are never hidden
  by hard delete except explicit owner deletes (which cascade to tasks,
  comments, attachments, memberships).
- **Float ordering**: `tasks.position` midpoints make drags O(1) writes; no
  renumbering.
- **Audit survives cascades**: `project.deleted` rows log with
  `project_id=NULL` + the name in `extra` so FK cascade cannot destroy the
  trail.
- **UTC everywhere**: all columns `TIMESTAMPTZ`, serialized ISO-8601 `Z`.

## Tests substitute SQLite

`backend/tests/` runs the same SQLAlchemy models against in-memory SQLite
(StaticPool) — no Postgres needed for the unit suite; the Docker stack and the
scenario exercise real Postgres.
