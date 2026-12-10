# MCP server — let AI agents drive TaskFlow

TaskFlow ships a [Model Context Protocol](https://modelcontextprotocol.io)
(MCP) server that exposes the TaskFlow REST API as 22 tools over **stdio**.
Point Claude Desktop, Claude Code, or any MCP-capable agent at it and the
agent can read and change a running TaskFlow instance — create projects, wire
up Kanban cards, comment with @mentions, triage the backlog — using exactly
the same API (and the same permissions) as the web app.

The server is published as its own repository,
[`taskflow-mcp`](https://github.com/lorenzoamantea1/taskflow-mcp), so it can
version independently of the app; this page is the integration guide for
TaskFlow (the server repo's README covers the package internals). The web app
also renders this guide in-app at **`/mcp`** (sidebar → *MCP*), with the setup
snippets pre-filled with your instance's API URL.

The server talks HTTP to whatever `TASKFLOW_URL` points at, so it works
against the local `docker compose` stack **or** a remote deployment. It does
not import backend code and is not part of the compose stack; it runs on the
machine where the AI agent runs.

## 1 · Install & run

```bash
git clone https://github.com/lorenzoamantea1/taskflow-mcp
cd taskflow-mcp
uv venv .venv
VIRTUAL_ENV=.venv uv pip install -e .

export TASKFLOW_URL=http://localhost:8000      # any TaskFlow instance
export TASKFLOW_EMAIL=you@example.com
export TASKFLOW_PASSWORD='…'

.venv/bin/taskflow-mcp                          # serves MCP over stdio
# or: .venv/bin/python -m taskflow_mcp
```

The process waits on stdio like every MCP server — you never interact with it
directly; an MCP client spawns it.

## 2 · Connect a client

**Claude Desktop** — `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "taskflow": {
      "command": "/absolute/path/to/taskflow-mcp/.venv/bin/taskflow-mcp",
      "env": {
        "TASKFLOW_URL": "http://localhost:8000",
        "TASKFLOW_EMAIL": "you@example.com",
        "TASKFLOW_PASSWORD": "…"
      }
    }
  }
}
```

**Claude Code**:

```bash
claude mcp add taskflow \
  -e TASKFLOW_URL=http://localhost:8000 \
  -e TASKFLOW_EMAIL=you@example.com \
  -e TASKFLOW_PASSWORD='…' \
  -- /absolute/path/to/taskflow-mcp/.venv/bin/taskflow-mcp
```

**DeepSeek Harness** — MCP servers arrive through a configuration-only
bundle that inserts the shipped `@deepseek-ai/dsh-mcp-client` plugin. Create
a bundle directory with a `package.json` manifest whose `"dsh"` field points
at the patch (`"dsh": { "bundle": { "patch": "./cordis.patch.yml" } }`), put
this in `cordis.patch.yml`, then install the directory from **Plugins → Add
plugin** (or have your agent install it):

```yaml
- insert:
    - id: taskflow-mcp
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: taskflow
        transport: stdio
        command: /absolute/path/to/taskflow-mcp/.venv/bin/taskflow-mcp
        env:
          TASKFLOW_URL: http://localhost:8000
          TASKFLOW_EMAIL: you@example.com
          TASKFLOW_PASSWORD: "…"
        failOnStartupError: true
```

The tools then appear as `mcp__taskflow__*` in every session of the profile.

**Pi** — user-level `~/.pi/agent/mcp.json` (a project-level `.pi/mcp.json`
overrides it in trusted projects), same `mcpServers` shape:

```json
{
  "mcpServers": {
    "taskflow": {
      "command": "/absolute/path/to/taskflow-mcp/.venv/bin/taskflow-mcp",
      "env": {
        "TASKFLOW_URL": "http://localhost:8000",
        "TASKFLOW_EMAIL": "you@example.com",
        "TASKFLOW_PASSWORD": "…"
      }
    }
  }
}
```

Or without touching files: `pi mcp add taskflow --env KEY=VALUE -- <bin>`;
`/mcp` inside a session inspects, reconnects and toggles servers.

**Hermes** — `~/.hermes/config.yaml`:

```yaml
mcp_servers:
  taskflow:
    command: "/absolute/path/to/taskflow-mcp/.venv/bin/taskflow-mcp"
    env:
      TASKFLOW_URL: "http://localhost:8000"
      TASKFLOW_EMAIL: "you@example.com"
      # ${VAR} placeholders resolve from the environment (including
      # ~/.hermes/.env) at connect time — use them to keep secrets out
      # of config.yaml.
      TASKFLOW_PASSWORD: "…"
```

Or `hermes mcp add taskflow --command <bin> --env KEY=VALUE`; reload a
running session with `/reload mcp`. `tools.include` / `tools.exclude`
per server filters which tools the agent sees.

**Any other client** — same shape: a stdio command plus the env vars above.
The server advertises the name `TaskFlow` and on-connect instructions that
tell the agent to start with `taskflow_whoami`.

## 3 · Authentication

| Env var | Mode |
| --- | --- |
| `TASKFLOW_URL` | Base URL of the TaskFlow API (default `http://localhost:8000`) |
| `TASKFLOW_EMAIL` + `TASKFLOW_PASSWORD` | **Preferred.** The server logs in lazily on the first tool call and re-logs in automatically whenever a token expires (access tokens live 30 minutes). |
| `TASKFLOW_TOKEN` (+ optional `TASKFLOW_REFRESH_TOKEN`) | Bring your own tokens. On a 401 the server rotates the refresh token; without one it errors cleanly. |

Email/password wins when both are set. Everything is per-process environment
— the server never writes credentials to disk, and it only ever acts with the
permissions of the account it logs in as (an agent acting as a *viewer* on a
team cannot change that team's projects, same as in the UI).

## 4 · Tool reference

All tools return the same JSON shapes as the REST API (see
[API.md](API.md)); errors come back as tool errors carrying the HTTP status
and the API's own message (e.g. `HTTP 404: Task not found`).

### Orientation

| Tool | What it does |
| --- | --- |
| `taskflow_whoami` | Current account + counts of teams/projects/tasks — the recommended first call |
| `get_overview` | Analytics snapshot: throughput and workload counters |
| `list_activity` | Recent audit-log entries, optionally filtered by `project_id`/`task_id` |

### Projects

| Tool | Notes |
| --- | --- |
| `list_projects` | Filters: `query`, `status`; paginated (`page_size` capped at 100) |
| `get_project` | Full project incl. member list |
| `create_project` | `name*`, optional `description`, `priority`, `start_date`, `deadline`, `team_id` |
| `update_project` | Partial; `unlink_team: true` detaches the project from its team |
| `archive_project` | `archived: true/false` toggle |

### Tasks & Kanban

| Tool | Notes |
| --- | --- |
| `list_tasks` | Rich filters: `project_id`, `status`/`priority` (CSV), `assignee_id` (user id or `"none"`), `query`, `tag`, `overdue`, `sort`/`order` |
| `get_task` | Full task incl. subtasks |
| `create_task` | `project_id*`, `title*`, optional `status`, `priority`, `due_date`, `assigned_user_id`, `tags` |
| `update_task` | Partial update; sending no fields is rejected locally (422) |
| `move_task` | Move a card to another column (`status*`); optionally place it relative to `before_task_id`/`after_task_id` — the server computes the float position midpoint |
| `delete_task` | Hard delete |
| `duplicate_task` | Copies the task (not comments/subtasks) into the same project |

### Comments & subtasks

| Tool | Notes |
| --- | --- |
| `list_comments` / `add_comment` | `add_comment` content supports `@username` mentions |
| `list_subtasks` / `add_subtask` / `update_subtask` | `update_subtask` can rename or toggle `done` |

### Teams

| Tool | Notes |
| --- | --- |
| `list_teams` | Teams the account belongs to |
| `create_team` | `name*`, optional `description`, optional `members: [{email, role}]` |

## 5 · Behaviour notes

- **Position math.** `move_task` implements the board's float-position
  scheme: appending lands at `last + 1024`; inserting before/after a card
  lands at the midpoint between neighbours. Two agents moving cards
  concurrently can still collide on a position — the API resolves ties
  deterministically, same as the UI.
- **No side effects on connect.** Tools are only executed when the agent
  calls them; `initialize`/`tools/list` never touch TaskFlow.
- **Rate limits.** The API's auth rate limit (10 login attempts/min/IP) is
  respected because the server logs in at most once per session and only
  re-authenticates on 401.

## 6 · Development

The server package lives in the [`taskflow-mcp`](https://github.com/lorenzoamantea1/taskflow-mcp)
repository: clone it, then

```bash
uv venv .venv
VIRTUAL_ENV=.venv uv pip install -e ".[dev]" ruff
.venv/bin/ruff check taskflow_mcp/ tests/
.venv/bin/pytest          # 20 tests, fully mocked — no stack needed
```

That repo's README documents the package layout and one design detail worth
knowing before contributing: `TaskFlowError` subclasses the SDK's
`ToolError`, because mcp 2.x only surfaces `ToolError` messages to the model
as `is_error` results — anything else is genericised to
"Error executing tool …".