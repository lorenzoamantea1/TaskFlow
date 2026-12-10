# TaskFlow Improvement Plan

Generated 2026-12-09 from a three-way audit (backend, frontend, infra/spec/docs)
of `HEAD` (`84ac2aa`), with headline findings independently re-verified.

**Baseline health (verified):** backend pytest 55/55 ✅ · frontend vitest 42/42 ✅ ·
`next build` clean ✅ · no TODO/FIXME debt in source. The project is functionally
complete against `TASKFLOW.md`; the items below are about correctness edges,
security posture, scale, and preventing regressions.

**Reading guide:** items are grouped into batches in suggested execution order.
Effort: S (< ~1 h) · M (~half day) · L (> half day). ✅ = independently verified
by the reviewer, not just reported. No P0 (no auth bypass / data-loss / RCE found).

---

## Batch 1 — Correctness & safety quick wins

Small diffs, user-visible breakage or security exposure, highest value per line.

### 1.1 ✅ Kanban `move` accepts `NaN`/`Infinity` positions → permanent 500s
**P1 · S · backend** — `app/schemas/task.py:46` (`position: float`),
`app/services/task_service.py:239-253`, `app/schemas/builders.py:85`.
Pydantic parses the JSON literals `NaN`/`Infinity`/`-Infinity` into float fields
(verified). A hand-crafted `PATCH /api/tasks/{id}/move` from any project member
stores a non-finite position; the response then fails serialization
(`JSONResponse.render` raises `ValueError` → HTTP 500, verified), the row keeps
the poison value so **every** read of that task 500s until manual DB repair, and
the WS outbox already broadcast a literal `NaN` (invalid JSON) that breaks
`JSON.parse` for every viewer of the project.
**Fix:** `position: float = Field(allow_inf_nan=False)` (verified to reject
NaN/Infinity while accepting normal floats) + a `math.isfinite` guard in
`task_service.move`; regression test posting `NaN`. Audit the same for any
future float input (e.g. `due_date` is safe — dates don't parse NaN literals).

### 1.2 ✅ Task detail reads the wrong URL param → `/projects/NaN` dead ends
**P1 · S · frontend** — `src/components/tasks/TaskDetailView.tsx:42-43`.
Route is `/projects/[id]/tasks/[taskId]` so `useParams()` yields `{ id, taskId }`,
but the component declares `useParams<{ projectId: string }>` and reads
`params.projectId` → `undefined` → `NaN`. The generic hides it from TypeScript.
Breadcrumbs render `/projects/NaN` (dead links) and the post-delete redirect
lands on the "Project unavailable" error screen — a broken dead-end in a core flow.
**Fix:** read `params.id`, or better use `task.project_id` for all links and the
redirect; add a render test asserting breadcrumb hrefs.

### 1.3 ✅ TanStack Query cache survives logout → cross-user data bleed
**P1 · S/M · frontend** — `src/stores/auth.ts:84-91,148-151`,
`src/components/Providers.tsx`, sign-out call sites in `Topbar.tsx`/`SettingsView.tsx`.
Logout is client-side navigation; the `QueryClient` lives on in `Providers` and
no query key includes the user id (`queryKeys.ts` verified — all entity-scoped).
When user B signs in on the same tab, **user A's** projects/analytics/notifications
render on first paint before background refetch. Privacy leak on shared machines.
**Fix:** call `queryClient.clear()` in the auth store's `clear()` /
`handleUnauthorized()` (the store already bridges to the API layer, so add a
matching bridge), or prefix all keys with the user id.

### 1.4 ✅ `bootstrap()` logs the user out on *any* error
**P1 · S · frontend** — `src/stores/auth.ts:135-146`.
`catch { clear() }` around `api.auth.me()` also fires on network failures
(`ApiError` status 0) and 5xx. A brief backend outage (compose restart, deploy,
laptop offline) wipes a still-valid persisted session; the user must fully
re-login after the backend recovers.
**Fix:** clear only on 401/403; on status 0/5xx keep the session and surface a
retry banner — WS reconnect + `refetchOnReconnect` recover naturally.

### 1.5 WebSocket reconnect never reconciles the cache → stale boards
**P1 · M · frontend** — `src/hooks/useWebSocket.ts:178-197`, `AppShell.tsx`.
`connected` is only a status badge. Events missed during a disconnect are lost
(no server replay), and nothing refetches on reconnect, so after a server
restart / laptop sleep the board keeps showing pre-disconnect data indefinitely.
**Fix:** on `connected` false→true, invalidate the active scopes (current
project's tasks, `projectsAll`, `notificationsAll` — or simply
`invalidateQueries()`). Long term: server-side resume cursor.

### 1.6 Task-list cache is never invalidated → search results go stale
**P1 · S · frontend** — `src/hooks/useWebSocket.ts:34-67`, `src/hooks/useTasks.ts`.
WS task events patch the board key + `["task", id]` and invalidate
`projectsAll`/`analyticsAll`, but never `["tasks","list",filters]` — the key
behind the global `/search` page. Remotely deleted tasks keep appearing; counts
and statuses rot until a window-focus refetch. (`useAddComment` already
invalidates the broad `["tasks"]` key — the pattern is known, just not applied.)
**Fix:** invalidate `["tasks","list"]` in the task WS branches and task
mutation hooks; add `tasksListAll` to `queryKeys.ts`.

### 1.7 In-flight token refresh can resurrect a logged-out session
**P1 · M · frontend** — `src/services/api.ts:126-151`, `src/stores/auth.ts:73-78`.
`tryRefresh()` is single-flight but not cancellable: if the user logs out (or is
force-logged-out) while a refresh is in flight, the completed refresh still calls
`rotateTokens()` → `status: "authenticated"` with fresh valid tokens. Sign-out
silently fails.
**Fix:** session-epoch guard — capture an epoch when refresh starts; no-op the
bridge callbacks if the session was cleared/changed meanwhile; reset
`refreshInFlight` in `clear()`.

### 1.8 ✅ Sample env ships `DEBUG=true` → account-takeover trap on public deploys
**P1 · S · infra** — `.env.example:7`, `backend/app/services/auth_service.py:141-142`,
`docs/DEPLOYMENT.md` checklist.
With `DEBUG=true` (the sample default), `POST /api/auth/forgot-password` returns
the reset token **to any unauthenticated caller** — copy the sample, deploy
publicly, and anyone can reset any account. The deploy checklist never mentions
the flag.
**Fix:** `DEBUG=false` in `.env.example`; make "set `DEBUG=false`" checklist
item #1 in DEPLOYMENT.md; warn in README quick start; optionally refuse boot
when `DEBUG=true` with a production marker.

### 1.9 Doc drift: `comment.created` vs `comment.new`, DATABASE.md columns
**P3 · S · docs** — `README.md:119`, `docs/API.md:92` say `comment.created`;
contract (`API_CONTRACT.md:167`) and code say **`comment.new`** (verified).
`docs/DATABASE.md` misnames `attachments.stored_path` (actual `file_path`),
`activity_logs.extra` (actual `metadata`), omits `users.token_epoch`,
`notifications.is_dismissed`, `activity_logs.team_id`, says "single initial
migration" (there are two), and its index list is wrong.
**Fix:** one-line corrections; regenerate the DATABASE.md table from the models.

---

## Batch 2 — Security & session lifecycle

### 2.1 Refresh rotation is check-then-act; revocation fails *open* on Redis outage
**P1 · M · backend** — `app/services/auth_service.py:100-117`,
`app/core/security.py:110-132`.
(a) Two concurrent refreshes with the same token can both pass the revocation
check before either write lands → double-spend of a stolen token. (b)
`is_refresh_revoked` catches Redis errors and falls through to an empty in-memory
set → during a Redis outage, logout/rotation revocation silently stops working.
**Fix:** atomic check-and-revoke (Redis `GETDEL`/`SET NX` or a DB single-use
row); fail **closed** on Redis errors (reject the refresh) or at minimum log loudly.

### 2.2 Access tokens are never revoked on logout / password reset
**P2 · M · backend** — `auth_service.py:120-127,146-169`.
Stateless 30-min JWTs keep working after logout and after `token_epoch` bumps
(which only gate refresh). The exact event that should kill stolen sessions
(password reset) leaves a 30-minute API window.
**Fix:** per-user "not-before" timestamp (epoch bump) checked in
`get_current_user`, cached in Redis; or document the window explicitly.

### 2.3 ✅ Deadline/overdue notifications are lazy-scan only — broken for non-polling users
**P1 · M · backend+infra** — `app/services/notification_service.py:110-159`,
sole caller `api/notifications.py:25`; DEVIATIONS #1.
Notifications of type `deadline`/`overdue` only materialize when the user's own
browser calls the list endpoint. Users who never open that page never get them;
no email reminder exists. The scan also **races** (concurrent GETs both insert →
duplicates; no unique constraint on `(user_id, type, link)`) and makes a GET
write to the DB.
**Fix:** scheduled scan for all users (APScheduler in-process, or a cron
sidecar hitting an internal endpoint) + unique index and
`INSERT … ON CONFLICT DO NOTHING`; keep the lazy scan as a fallback but make it
idempotent. Update DEVIATIONS #1 and the DEPLOYMENT.md "cron is harmless" note.

### 2.4 ✅ SMTP path exists but is unreachable from the Docker stack
**P1 · S · infra** — `app/services/email_service.py:13-30`,
`app/core/config.py:47-52`, `docker-compose.yml` backend `environment:`.
Compose passes no `SMTP_*` vars, so in every documented deployment verification
and reset emails go to container stdout only; the flows complete solely via the
DEBUG token (see 1.8). The real email path is dead code in production.
**Fix:** pass `SMTP_*` through compose (with `${SMTP_HOST:-}` defaults), document
in `.env.example` + SETUP.md + deploy checklist. Note: only STARTTLS/587 exists —
no implicit-TLS/465.

### 2.5 ✅ `@mention` notifications are advertised but never produced
**P2 · M · backend** — `app/schemas/common.py:13` (type exists),
`API_CONTRACT.md:20`, CHANGELOG 0.1.0 ("Comments with `@mention` parsing");
grep confirms **no mention-parsing code anywhere** (verified).
The UI plumbs a `mention` icon/label, but `create_comment` only notifies the
assignee and prior commenters. A documented feature silently does nothing.
**Fix:** implement `@username` extraction in `create_comment` (resolve to
project members, create `mention` notifications + fan-out) — or remove the type
from the enum/contract/changelog and record it in DEVIATIONS.

### 2.6 ✅ Rate limiting & audit IP attribution break behind the recommended TLS proxy
**P1 · S · backend+infra** — `app/middleware/rate_limit.py:56-58` (raw ASGI peer),
`backend/entrypoint.sh:9` (no `--proxy-headers`), DEPLOYMENT.md recommends
Caddy/nginx/Traefik.
Behind the docs' own proxy, every request appears to come from the proxy: the
10/min auth bucket becomes 10/min **globally** (429 storm on login across users)
and logs lose real client IPs.
**Fix:** `--proxy-headers --forwarded-allow-ips='<trusted range>'` in the
entrypoint (or a `TRUSTED_PROXY_CIDRS` setting), documented in DEPLOYMENT.md.

### 2.7 Attachment validation lacks content sniffing and per-user quotas
**P2 · M · backend** — `app/services/attachment_service.py:26-45,58-69`.
Extension + **client-declared** MIME allow-list only; a `.png`-named HTML/JS file
is stored as-is (disposition mitigates stored XSS, but nothing verifies magic
bytes). No per-user storage quota (disk exhaustion via many 10 MiB uploads).
Uploads also buffer the whole file in memory before writing.
**Fix:** magic-byte verification (`python-magic`) against the declared type →
415 on mismatch; per-user quota; stream chunks to the temp file.

### 2.8 Smaller auth/config hardening (bundle)
**P2/P3 · S · backend**
- `logout` doesn't verify the refresh token's `sub` matches the caller
  (`auth_service.py:120-127`) — add the ownership check.
- No `SECRET_KEY` strength validation (`core/config.py:27`) — fail fast on short
  keys like `POSTGRES_PASSWORD` does.
- Module-global Redis clients are never closed on shutdown
  (`core/security.py:95`, `middleware/rate_limit.py:24`) — dispose in lifespan.
- Default CORS regex matches any dotless origin (`http://anything`) together with
  `allow_credentials=True` (`core/config.py:10-15`) — tighten; credentials aren't
  needed for Bearer auth.
- Register/member-add error messages enable email/username enumeration
  (`auth_service.py:63-66`, `project_service.py:144-146`) — genericize where the
  product allows.
- WS access token rides in the query string (`api/ws.py:37`); in-app logs are
  scrubbed, but intermediate proxies still see it — consider first-message auth.

---

## Batch 3 — Quality infrastructure (prevent rot)

### 3.1 ✅ No CI/CD pipeline or automated quality gates exist
**P1 · M · infra** — `.github/` absent (verified); every gate is manual, so the
55/42/36 suites can rot silently.
**Fix:** `.github/workflows/ci.yml` with jobs: backend lint+typecheck+pytest
(after 3.2), frontend `lint` + `tsc --noEmit` + vitest, `docker compose build`
(proves both Dockerfiles), and a scenario-smoke job (compose up with `DEBUG=true`,
wait on `/api/health`, run `scripts/scenario.py`, assert exit 0).

### 3.2 No backend lint/typecheck/coverage tooling; frontend has no typecheck script
**P2 · S · infra** — `backend/requirements-dev.txt` is pytest-only; no
`pyproject.toml` anywhere; `frontend/package.json` lacks `typecheck`/coverage.
**Fix:** add `ruff`, `mypy`, `pytest-cov` + minimal config; add
`"typecheck": "tsc --noEmit"` and `@vitest/coverage-v8`. Prerequisite for 3.1.

### 3.3 Migrations are never exercised by tests; no drift check
**P2 · M · backend** — tests build schema via `Base.metadata.create_all`
(`tests/conftest.py:35`), bypassing `migrations/` entirely; a divergent
migration passes CI and fails in production.
**Fix:** CI step: `alembic upgrade head` against a scratch Postgres, then
`alembic check`/autogenerate asserting an empty diff.

### 3.4 ✅ No browser E2E — spec §9 suggests Playwright
**P2 · L · frontend+infra** — `scripts/scenario.py` is HTTP/WS-level only; the
actual UI (drag-and-drop, WS→cache flow, auth redirects, modals) is exercised by
nothing. Batch-1 bugs like 1.2 would have been caught by one E2E test.
**Fix:** Playwright with 3-5 golden paths (register→login→project→task→drag a
card; delete-redirect; two-session realtime; 401→refresh→retry) against the
compose stack, run in CI.

### 3.5 Unit-test gaps on the riskiest logic
**P2 · M · frontend** — current 42 tests cover mostly happy paths. Missing:
the 401→refresh→retry + single-flight logic in `api.ts` (most intricate code in
the repo); WS `task.deleted`/`comment.new`/`notification.new` branches;
`utils/rbac.ts` (the whole permission mirror); `utils/files.ts` allow-list;
`useTaskDetail`/`useProjects`/`useNotifications` hooks; BoardView render test.
**Fix (in order):** api refresh/retry/logout-race tests → `applyWsEvent`
branches → rbac matrix table test → BoardView (filter + drag end → correct
PATCH) → attachment validation table test.

### 3.6 ✅ No backup/restore tooling
**P1 · M · infra** — DEPLOYMENT.md says "schedule pg_dump" in one sentence; the
repo contains nothing. One `docker compose down -v` or disk failure loses the DB
and all attachments.
**Fix:** `scripts/backup.sh` (pg_dump `-Fc` + tar of the `uploads` volume,
rotation) and `scripts/restore.sh`; pre-deploy hook in `deploy.sh`; document a
cron/systemd timer.

### 3.7 `deploy.sh` gaps
**P3 · S · infra** — `deploy.sh:58` swallows registry errors
(`--ignore-pull-failures … || true`); no post-deploy smoke (health curl /
scenario); no rollback; §14's "restart containers, data intact" step is manual.
**Fix:** fail loudly on pull errors; post-up `/api/health` check + optional
`--smoke` scenario run; `--backup` step (pairs with 3.6).

---

## Batch 4 — Performance & scale

### 4.1 Case-insensitive user lookups bypass the indexes
**P2 · S · backend** — ✅ verified `repositories/user_repo.py:9-29`:
`WHERE lower(email) = $1` cannot use the plain btree index → full `users` scan on
every login/register/forgot-password. Emails are already stored lowercased, so
the `func.lower` on email is redundant.
**Fix:** normalize `username` to lowercase on write and query columns directly
(hit indexes), or add functional indexes / `citext`.

### 4.2 Analytics load every task into Python; team roll-up is O(users × tasks)
**P2 · M · backend** — `services/analytics_service.py:59-62,192-257`: all four
endpoints select full ORM rows and aggregate in-app; `team_analytics` re-filters
the whole task list once per member. Most expensive path in the app.
**Fix:** push aggregation into SQL (`count`/`filter`/`case`, grouped
`date_trunc` for weekly buckets); one `GROUP BY assigned_user_id` pass instead
of per-user scans.

### 4.3 ✅ `GET /api/teams` is an N+1
**P2 · S · backend** — ✅ verified `api/teams.py:30`: `build_team_out` per team
issues its own `team_members` query (up to 100 extra queries/page). Other list
endpoints batch correctly.
**Fix:** batch member lookup for the page in one grouped query (mirror
`members_for_projects`).

### 4.4 Kanban position races + float precision collapse; no renormalization
**P2 · M · backend** — `task_service.py:102-112` (`1000*count` on create —
concurrent creates collide), `:239-253` (move trusts client floats, no locking);
repeated midpoint insertion eventually underflows to equal floats (only the `id`
tiebreak saves ordering); positions drift unboundedly.
**Fix:** serialize moves per `(project, status)` (row/advisory lock) and
recompute positions server-side from current neighbors; renormalize when gaps
get small (or switch to LexoRank/gapless integers).

### 4.5 Search is LIKE-substring only — no FTS, no ranking, seq scans at scale
**P2 · M · backend** — ✅ `repositories/_search.py:11-18`,
`task_repo.py:58-63`: leading-wildcard `LIKE %q%`, no index, contract calls it
"full-text". Adequate at team scale; partial vs §7.3.
**Fix:** generated `tsvector` column (title+description) + GIN index with
`websearch_to_tsquery`, or `pg_trgm` GIN for a minimal change; keep LIKE fallback.

### 4.6 Missing indexes for actual query patterns
**P3 · S/M · backend** — `notifications` filtered by `type`/`is_dismissed` and
ordered by `created_at` (scan + listing) with only `(user_id, is_read)` indexed;
the global activity OR-feed (`project_id IN … OR team_id IN … OR …`) is poorly
served; see 4.5 for search.
**Fix:** `(user_id, type)`, `(user_id, is_dismissed, created_at)`; revisit the
activity feed design if it grows hot.

### 4.7 Frontend perf bundle: Recharts splitting, board churn, invalidation storm
**P2 · M · frontend** — (a) Recharts statically imported in both chart views,
zero `next/dynamic` usage — the dashboard pays the full library before stats
paint; (b) board search input re-renders every card per keystroke (no debounce,
`TaskCard` not memoized — ProjectsView already debounces at 300 ms); (c) every
task WS event triggers ~6 refetches (board + all projects + all 4 analytics).
**Fix:** `next/dynamic` the chart sections; `memo(TaskCard)` + debounce board `q`
(~250 ms); coalesce WS invalidations per project (~500 ms) and drop
`analyticsAll` from per-task events (60 s staleTime suffices).

### 4.8 Comments capped at the *oldest* 100; huge boards unvirtualized
**P2 · M · frontend** — ✅ verified `useTaskDetail.ts:8-17`: `page_size: 100`,
default page 1, ascending order → tasks with >100 comments show the first 100
and never the recent ones, with no "load more" signal. Boards render every task
unpaginated (contract) — thousands of `Draggable`s on big projects.
**Fix:** fetch the last page (compute from envelope `total`) or add newest-first
+ scroll-up; cap board rendering per column (e.g. first 50 + "show all") or add
`@tanstack/react-virtual`.

---

## Batch 5 — Product gaps & polish (spec completion)

### 5.1 ✅ Member "invitations" = add-existing-user-by-email only
**P2 · M · backend+frontend** — §3.6 implies inviting people without accounts;
`project_service.py:140-146` / `team_service.py:58-60` 404 on unknown email.
**Fix:** pending-invitation tokens (the tokens table already supports
single-use hashed tokens) emailed and accepted on register — or document the
limitation explicitly in contract/README.

### 5.2 Notification read/delete state isn't broadcast over WS
**P3 · M · backend+frontend** — `notification_service.py:66-107` emits no events;
unread counts go stale across tabs/devices until refetch — a realtime gap in a
WS-first app.
**Fix:** emit `notification.updated`/`notification.deleted` directed events;
clients patch the unread badge.

### 5.3 Error/empty-state inconsistencies
**P2 · M · frontend** — Project detail "Tasks" tab has no ErrorState (blank
section on failure; BoardView does it correctly); AnalyticsView hides *all*
loaded data behind the first error and shows "No data yet" empty states *while
loading*; DashboardView/ActivityTab swallow errors into empty states.
**Fix:** per-section error/empty/loading states; full-page ErrorState only when
the primary query fails.

### 5.4 Destructive actions without confirmation
**P3 · S · frontend** — comment delete, attachment delete, project-member remove
skip `ConfirmDialog`, unlike task/project/team deletes. Also: one shared
`archive.isPending`/`changeRole.isPending` disables *every* card/selector.
**Fix:** add ConfirmDialog; scope pending flags per row.

### 5.5 Remaining a11y gaps
**P2/P3 · S · frontend** — (a) light-mode secondary text uses `slate-400`
(#a4a4a2 ≈ 2.6:1 on white — fails WCAG AA; used for dates/counts/hints in many
views) → bump to `slate-500` (≈ 4.6:1) or a dedicated token; (b) closed mobile
sidebar drawer stays in the tab order → `inert`/`aria-hidden` when closed;
(c) kanban drag handle has no visible focus style and library keyboard DnD is
undiscoverable → `focus-visible:ring` + a one-line hint; (d) analytics `<th>`
lacks `scope="col"`; Topbar menu lacks arrow-key navigation; Toaster double-announces.

### 5.6 Compose hardening & supply chain
**P2/P3 · M · infra** — no resource limits / `no-new-privileges` / `cap_drop` /
`read_only` on any service; base images on floating minor tags with no
Dependabot; Redis RDB-only (`--save 60 1`) can resurrect revoked refresh tokens
after a crash (narrow: epoch bumps still protect resets).
**Fix:** modest `deploy.resources.limits` + security options; pin images by
digest + Dependabot; `appendonly yes` or document the window.

### 5.7 Frontend scaffolding & dead code
**P3 · S · frontend** — no `global-error.tsx` (layout-level crash escapes both
error boundaries); no `loading.tsx` files; per-page `metadata` only on
dashboard/search; dead exports (`STATUS_BADGE`, `canViewProject`, unused
analytics fields); member-management UI duplicated between ProjectDetailView and
TeamDetailView; dirty-field resync duplicated in two views (extract
`useServerSyncedForm`); no request timeouts/aborts wired (hung backend leaves
queries pending forever); `tryRefresh` treats a 500 from `/refresh` as an auth
failure; notification client-side type filters run after server pagination
(pages can appear empty).

### 5.8 Single-worker constraint has no guardrail
**P2 · S · infra** — Redis is correctly shared for revocation/rate-limit, but WS
fan-out is per-process (`ws_manager.py` socket dict + per-process outbox
dispatch). An operator following DEPLOYMENT.md item 7 (`uvicorn --workers N`)
gets **silently lost** real-time updates.
**Fix:** pin `--workers 1` explicitly with a comment, make the docs item louder
("multi-worker **breaks** WS fan-out without a relay"), or add a Redis pub/sub
relay for the outbox.

### 5.9 WS outbox durability + shutdown semantics
**P3 · M · backend** — events dispatch best-effort after commit
(`database.py:57-72`); a crash between commit and dispatch loses the update with
no client-side gap detection. `shutdown_outbox` **cancels** pending dispatch
tasks, contradicting CHANGELOG 0.2.0's "drains" claim.
**Fix:** await/drain with a timeout on shutdown and correct the changelog; if
at-least-once matters, a persisted outbox table or monotonic seq ids for resync.

---

## What is already well done (keep)

- **Attachment handling**: extension+MIME allow-list, UUID storage names,
  temp-file-then-post-commit-rename, unlink only after commit, clean 404 on
  missing files, `nosniff` + strict CSP — stored-XSS well mitigated.
- **Kanban move planning** (`utils/kanban.ts` + `useMoveTask`): id-based drop
  targets, plan-before-cache-write, snapshot rollback — the best-engineered part
  of the frontend, with regression tests for both historical bugs.
- **Transaction discipline**: `commit_and_outbox` everywhere, post-yield commit
  safety net, clean `after_commit`/`on_rollback` hook system.
- **WS scope refresh** (re-resolve ≤30 s, accept-then-close 4401), password-reset
  `token_epoch` revocation + sibling-token burning, LIKE wildcard escaping.
- **Type safety**: zero `any` in `src`; `types/api.ts` faithful to the contract;
  modal/dialog a11y (focus trap, restore, Escape); dirty-field realtime resync.
- **Secrets hygiene**: env files never committed, mandatory secrets fail fast,
  loopback-bound Postgres/Redis, non-root images, health-gated compose startup.

## Suggested execution order

1. **Batch 1** (all S except 1.3/1.5/1.7): one or two focused sessions remove
   every user-visible breakage and the ATO trap.
2. **Batch 3.1 + 3.2** (CI + tooling) next — cheapest insurance against
   regressions while the rest changes.
3. **Batch 2** (security lifecycle), then **3.3–3.7** (drift check, Playwright,
   tests, backups).
4. **Batch 4** when data volumes grow or as deliberate hardening; 4.1/4.3 are
   cheap enough to fold into Batch 2 work.
5. **Batch 5** as product/completion work; 5.5a (contrast) and 5.3 are the
   most user-visible.

---

## Execution log

Running record of what has been implemented (commits + CHANGELOG carry the
detail). Items are NOT struck out here; this log is the resume point.

- **2026-12-09 — Batch 1 complete** (1.1–1.9): backend NaN/Infinity guard +
  422-safe validation errors (1.1); task-detail param fix + render test
  (1.2); query-cache clear on logout (1.3); bootstrap survives transient
  errors (1.4); WS-reconnect invalidation (1.5); `tasksListAll` invalidation
  in WS branches + task mutations (1.6); refresh session-epoch guard (1.7);
  `DEBUG=false` sample env + deploy checklist (1.8); doc drift incl.
  DATABASE.md regeneration (1.9). Gates: pytest 56/56, vitest 59/59, tsc,
  eslint green.
- **2026-12-09 — Batch 2 complete** (2.1–2.8): atomic fail-closed refresh
  rotation (2.1); epoch-based access-token revocation on logout/reset (2.2);
  hourly APScheduler deadline/overdue sweep with unique-index idempotency +
  migration `3d8b2f9a1c64` (2.3); SMTP passthrough in compose (2.4);
  `@mention` notification production (2.5); proxy-header-aware rate limiting
  and audit IPs via `TRUSTED_PROXY_CIDRS` (2.6); attachment magic-byte
  sniffing + per-user quota + streaming (2.7); hardening bundle (2.8).
  Deviations: #1 rewritten, #14–#17 added. Gates: pytest 107/107, mypy 0,
  ruff clean.
- **2026-12-09 — 3.1 + 3.2 complete**: `.github/workflows/ci.yml` (backend
  ruff+mypy+pytest+cov, frontend lint+typecheck+vitest, `docker compose
  build`, compose-up + §14 scenario smoke); backend dev tooling (`ruff`,
  `mypy`, `pytest-cov` pinned in `requirements-dev.txt`, config in
  `backend/pyproject.toml`, mypy at zero errors on `app/`); frontend
  `typecheck` + `coverage` scripts (`@vitest/coverage-v8`). Docs: TESTING.md
  §1/§2/§4. Remaining CI-adjacent gap: 3.3 (migration drift check) is not in
  the workflow yet.
- **2026-12-09 — UI redesign Phases 1–4 complete** (see
  `docs/UI_REDESIGN_PLAN.md`): closes §5.5a/b/c/d (contrast tokens, inert
  drawer, drag focus + hint, table scopes + menu keys), §5.3 per-section
  error/empty states, §5.4 confirmations on destructive paths, §5.7 dead
  exports (`STATUS_BADGE`; `canViewProject` deferred to the §3.5 rbac test
  work) and §4.7a dynamic chart imports. Remaining Batch-4/5 perf and product
  items untouched.- **2026-12-09 — Batch 3 complete** (3.3–3.7): migration drift gate
  `scripts/check_migrations.sh` + `migration-drift` CI job (3.3); Playwright
  browser E2E suite `frontend/e2e/` (7 specs: golden-path drag+persist,
  task-delete redirect, two-context realtime, 401 refresh/dead-session,
  auth redirects; self-pacing against the auth rate limit) + `e2e` CI job
  (3.4); frontend unit test expansion — useWebSocket 13, rbac 93, BoardView
  drag seam 13, files 50 (221 total) (3.5); `scripts/backup.sh` +
  `scripts/restore.sh` with retention, cron recipe, verified scratch-DB
  restore drill (3.6); `deploy.sh` loud pull failure, health smoke,
  `--smoke`/`--backup` flags (3.7). Gates: pytest 107/107, ruff/mypy clean,
  vitest 221/221, tsc + eslint green, E2E 7/7 against the live stack ×3.
  All of `docs/IMPROVEMENT_PLAN.md` Batch 1–3 done; Batch 4 (performance)
  and Batch 5 (polish) remain.
- **2026-12-09 — Batch 4 wave 1 complete** (4.1, 4.2, 4.3, 4.5, 4.6):
  lowercase username normalization + direct index-serving lookups with data
  migration `a7c4e1f9d2b8` (4.1); notification indexes `(user_id, type)` and
  `(user_id, is_dismissed, created_at)` (4.6); analytics pushed into SQL with
  one-pass team roll-up and dialect-aware week buckets, response shapes
  unchanged (4.2); `GET /api/teams` N+1 batched (4.3); PostgreSQL FTS
  (generated tsvector + GIN + `websearch_to_tsquery`/`ts_rank`, LIKE
  fallback on SQLite) with migration `a7c2e9f41b83` (4.5). Integration:
  migration chain rewired into a single head, `env.py` include_object filter
  for the unmapped FTS column (drift gate green), compose DB resynced.
  Gates: pytest 128/128, ruff + mypy clean, drift check OK. Remaining in
  Batch 4: 4.4 (kanban move serialization), 4.7/4.8 (frontend perf).
- **2026-12-09 — Batch 4 wave 2 complete; BATCH 4 DONE** (4.4, 4.7, 4.8):
  kanban moves/creates serialized per `(project, status)` with advisory
  locks, server-recomputed positions from real neighbours, renormalization
  at 1e-6 gap collapse, collision-free creates (4.4; API_CONTRACT §Kanban
  updated, DEVIATIONS #18); `memo(TaskCard)` + 300 ms board search debounce
  (4.7b); WS task-event invalidations coalesced per project (~500 ms
  trailing) with `analyticsAll` dropped from task events (4.7c); comments
  fetch the last page from envelope `total` and kanban columns cap at 50
  cards with "Show all" toggle (4.8). 4.7a verified already done (dynamic
  chart imports, redesign phase). Flaky UTC test fixed. Gates: pytest
  137/137, ruff + mypy clean, vitest 236/236, tsc + eslint + next build
  green. **Batch 5 (product gaps & polish) is the last remaining batch.**
- **2026-12-10 — Batch 5 complete; IMPROVEMENT_PLAN FULLY DONE** (5.1–5.9):
  directed `notification.updated`/`notification.deleted` WS events + client
  badge/list patching (5.2); per-section error/empty states closed the last
  three swallows — dashboard weekly chart, ActivityTab, team-detail project
  list (5.3); 5.4 verified already closed (ConfirmDialog + per-row pending);
  Toaster double-announce fixed, 5.5 spot-checks pass (5.5); compose
  hardened — limits, no-new-privileges, cap_drop, read_only+tmpfs, digest
  pins, Dependabot, Redis AOF everysec (5.6); `--workers 1` pinned in the
  entrypoint + loud DEPLOYMENT.md guardrail (5.8); global-error.tsx,
  (app)/loading.tsx, per-page metadata, dead-export sweep, 15 s request
  timeouts, refresh-5xx transient fix, honest notification filters (5.7);
  outbox shutdown drains with a 5 s timeout (5.9; the 0.2.0 "drains" claim
  is now accurate); invite limitation documented in README/API_CONTRACT/
  DEVIATIONS #19 (5.1). Bonus fixes from the hardened-stack scenario run:
  blanket notification unique index → PARTIAL (deadline/overdue only) —
  second kanban move no longer 409s (migration `b1d5e8f30a92`); Postgres
  `rowcount=-1` quirk that silently dropped scan WS events fixed; scenario
  position expectation updated for 4.4. Gates: pytest 151/151, ruff + mypy
  clean, vitest 264/264, tsc + eslint + next build green, drift check OK,
  scenario 37/37. **Batches 1–5 all complete.**
