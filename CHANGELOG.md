# Changelog

All notable changes to TaskFlow. Built against the spec in `TASKFLOW.md` and
the pinned wire format in `API_CONTRACT.md`.

## [Unreleased]

### Added — self-service password change (2026-12-23)

- **Change password on its own screen**: prove the current password, set a
  new one (`POST /api/auth/change-password`). The new password goes through
  the registration policy (length + common-password blocklist); a wrong
  current password is a 403 (the session survives a typo) and changes
  nothing.
- The server bumps `token_epoch` on success: every other session (and the
  old pair) dies; the fresh pair is returned and rotated into the HttpOnly
  cookie so the browser that changed the password stays signed in.
- The form lives on its own screen at `/change-password`, in the auth-suite
  layout; the profile's Password card links to it and keeps the email-reset
  request ("Request password reset link") as the fallback for a forgotten
  current password.

### Added — account utilities (2026-12-23)

- **Close / reopen account**: `users.closed_at` + migration `d2a7f5b8c431`;
  a closed account refuses login (403) and its live access/refresh tokens
  die immediately. Reversible.
- **Delete account**: hard delete behind a confirm dialog; the schema
  cascades everything the account owns. Self-close and self-delete are
  guarded with 422 on the API and disabled in the row menu.
- **Force password reset**: bumps `token_epoch` (sessions revoked at once)
  and mails a fresh single-use reset link.
- **Resend verification email** for any account from the directory.
- The directory row carries a kebab menu with those utilities; the status
  cell shows a Closed badge while the flag is set.
- **Fix**: `User.owned_projects` now matches the repo's cascade contract
  (`cascade="all, delete-orphan", passive_deletes=True`); the ORM's
  `SET owner_id = NULL` pre-empting the DB cascade is what made account
  deletion surface as a 409.

### Added — administration surface (2026-12-23)

- **Platform admin account**: `users.is_admin` + migration `b8d4c6f1a927`;
  seeded at API startup (`ADMIN_EMAIL` / `ADMIN_USERNAME` / `ADMIN_PASSWORD`,
  idempotent — later boots only repair the flag).
- **`/api/admin/*`** (require_admin): overview counters + 14-day signup
  series, the user directory (search / sort / pagination) and two row
  controls — the admin flag (`PATCH`, self-demote guarded with 422) and the
  login-lock release (`POST …/unlock`).
- **`/admin` dashboard**: stat cards, the signup sparkline, a needs-attention
  block and the directory table with its controls; the sidebar Admin row and
  the palette entry exist only for admins, and the route bounces everyone
  else to the dashboard.

### Changed — administration follow-ups (2026-12-23)

- **Register collision is create-or-login** (pentest #411): the duplicate
  session now requires the password to match; a mismatch is the same 401
  login returns. The old behaviour handed the existing account to anyone
  who knew the email.
- **Refresh gate follows the cookie** (pentest #386 tail): after a reload the
  store's refresh token is gone, so the 401-retry gate tests the access
  token and the refresh exchange goes bodyless — the httpOnly cookie
  carries the session instead of a rejected refresh.
- **E2E tamper seam**: the session specs mutate the store through
  `window.__taskflowAuth` so memory and localStorage change atomically (a
  bare localStorage write raced the store's persist flush).

### Changed — #352 re-test delta (2026-12-23)

- **Refresh token cookie**: httpOnly `taskflow_rt` (`SameSite=Lax`) set on
  register/login/refresh and cleared on logout; the frontend persists only
  the user + access token. CORS `allow_credentials` on; the JSON body still
  carries the token for non-browser clients.
- **CSP residual investigated**: a per-request nonce for `script-src` was
  tried and rejected — Next 16's PPR bakes its RSC-payload inline scripts
  without one, and a nonce-governed policy blocks them (hydration dies).
  The theme init script moved to `public/theme-init.js` (external, so
  `'self'` covers it, one inline script less). `'unsafe-inline'` stays for
  scripts and style attributes.
- **WS handshake**: `Authorization` header accepted with or without the
  `Bearer` scheme; invalid header tokens fail the handshake with 401.
- **Register oracle dead**: duplicate email/username returns the same 201
  body and resends verification; common-password denylist → 422.
- **Task delete tier**: creator + project admin; the self-assign quirk is
  gone. Member-role PATCHes answer 400 for the owner row at every role.

### Changed — pentest #352 follow-ups (2026-12-23 engagement)

- **Frontend security headers**: CSP, X-Frame-Options,
  X-Content-Type-Options, Referrer-Policy and Permissions-Policy on every
  response; `X-Powered-By` dropped (`poweredByHeader: false`). CSP
  `connect-src` uses the baked API/WS origins when present, scheme
  wildcards otherwise.
- **Login lockout**: five consecutive failures lock the account for 15
  minutes (`423`); a successful login clears the counter. New
  `users.failed_logins` + `users.locked_until` columns and migration;
  `LOGIN_MAX_FAILURES`/`LOGIN_LOCK_MINUTES` are env-tunable.
- **WS auth**: `Authorization: Bearer` accepted on the handshake (the
  `?token=` carriage stays for browsers), so non-browser clients can keep
  the JWT out of the request line.
- Documented: task update/delete ACL tiers and the self-assign quirk,
  role-dependent 400/403 error paths, localStorage JWT rationale, the
  second engagement report (`docs/PENTEST.md`, `docs/API.md`).

### Changed — pentest follow-ups (2026-12-22 engagement)

Three low-severity findings on the public host ([docs/PENTEST.md](docs/PENTEST.md));
all addressed:

- **API docs gated**: `/docs` and `/openapi.json` stay open in `DEBUG` and
  require a bearer token (`Authorization` header or `?token=`, the WS
  precedent) otherwise; `/docs` embeds the token in its spec URL so
  Swagger UI keeps loading. The anonymous spec + Swagger exposure is gone
  in production.
- **Image optimizer sink closed**: the `next.config` remote-pattern allowlist
  is now empty — no in-app image goes through `/_next/image` (avatars render
  `unoptimized`, MCP brand marks are plain `<img>`), so the server-side fetch
  primitive answers foreign URLs with 400.
- **Team cascade documented**: `docs/API.md` gains a "Roles & project access"
  section stating the resolution contract (owner → explicit project role →
  team role, direct role wins) and the membership cascade.

### Changed — interface polish

Unslop pass over the whole app (shared components carry most of it):

- **Greetings give way to context titles**: the dashboard heading is now
  `Dashboard` (the description line keeps the week context) and the login
  card reads `Sign in`; the vitest and e2e asserts moved with them.
- **Weights settle at 400–500**: page titles, card titles and stat figures
  move from semibold to medium — hierarchy comes from size and colour now;
  negative tracking survives only on the 56px hero headline.
- **Hero headline joins the type scale**: 36px on mobile, 56px from `sm`.
- **Placeholders read as labels, not invitations**: `Search tasks`,
  `Write a comment`, `Add subtask`, `Filter tasks` and the rest lose their
  trailing ellipsis; the @mention hint moves to the comment composer's
  caption row.
- **Off-grid heights return to the 4px scale** (`Live` pill 24px, count
  badges 20px) and the progress bar animates `transform` (scaleX) instead
  of `transition-all` on width.

### Changed — email design

- **Verification/reset mail is branded HTML now** (`email_service`): a 600 px
  card in the app palette (warm-paper canvas, accent bar, logo + wordmark
  header — the Lucide `square-kanban` mark shipped as a CID image, no image
  host needed), a CTA button per flow, a copy-paste token box on reset mail,
  and a send-date footer. `multipart/alternative` keeps a plain-text twin;
  console mode and failure containment are unchanged. Links are absolute now
  and follow the **current URL**: browser-triggered mail builds them from the
  request `Origin` header (the page the user is on), with a new `APP_URL`
  setting (default `http://localhost:3000`, compose passthrough) as the
  fallback for non-browser callers. `send_verification` /
  `send_password_reset` replace the ad-hoc `send_email` calls in
  `auth_service`; see `docs/EMAIL.md`.

Correctness & safety quick wins — improvement-plan Batch 1 (historical).

### Fixed — visual polish audit

Full-app screenshot audit (18 routes, both themes) plus a ranked subagent
review; every finding implemented:

- **Chart axis ticks no longer clip at the plot edges** (P1): the throughput
  chart's first/last x labels were centred on the plot edge under the
  negative left margin ("Sep 21" rendered as "ep 21"). Ticks are now
  edge-anchored (`start`/`end` at the extremes, `middle` between), so long
  labels survive at any width.
- **Progress bars stop double-reporting counts** (P1): `ProgressBar` rendered
  its label/percent row whenever a `label` was passed, so callers that draw
  their own numbers beside the bar (project cards, project-detail meta
  strip) showed the percent twice and wrapped long labels. `showLabel` now
  solely gates the visible row; `label` remains the accessible name.
- **Unassigned tasks get a quiet placeholder, not fake initials** (P2): the
  dashboard deadline list fed the literal string "Unassigned" to `Avatar`,
  painting a "UN" chip. `Avatar` now renders a dashed user-icon placeholder
  for null/empty names in both themes.
- **Real pluralization for counts** (P2): "2 comment(s)", "2 member(s)" and
  "3 notification(s) marked as read" replaced by a `pluralize()` helper
  ("2 comments", "1 member", …).
- **Activity links look clickable at rest** (P2): project names and
  "View task" in the activity meta line carried hover-only affordances;
  they now keep a hairline underline that strengthens on hover.
- **Disabled buttons are unambiguously inert** (P2): the blanket
  `disabled:opacity-50` left btn-primary a faded solid slab that still read
  as enabled in light mode and muddy in dark. `.btn:disabled` now uses a
  neutral `surface-2`/`ink-3` chip in every variant.
- **Team-delete copy matches backend semantics** (P2): deleting a team
  cascades memberships and sets `projects.team_id` to NULL — the danger
  zone and confirm dialogs now say exactly that ("Projects and tasks are
  untouched — they just stop being linked to it") instead of the ambiguous
  "removes membership; linked projects keep working".
- **Search filters follow the app's data typography** (P3): due-date inputs
  render in the mono `num` face and the page sets `color-scheme` per theme
  so the native picker chrome tracks dark mode; "Order: default" is now
  "Direction: default" (aria-label "Sort direction"); project group headers
  use the same "N shown" convention as the project-detail tab chips.
- **Profile "Member since" is date-only** (P3): hour:minute of joining was
  noise at that granularity.
- **Landing hero rhythm tightened** (P3): dropped the `lg:min-h-[520px]`
  stretch that left a band of dead space under the hero CTA.
- **Board edge fades signal horizontal overflow** (P3): at ~1440px the fifth
  kanban column clipped with no affordance; the scroller now fades the edge
  that has more columns behind it (and the trailing one once scrolled),
  driven by scroll position + a `ResizeObserver`.

### Fixed

- **Kanban moves reject non-finite positions** (1.1): `TaskMoveRequest.position`
  now uses `Field(allow_inf_nan=False)`, the service guards with
  `math.isfinite`, and the `RequestValidationError` handler keeps 422 bodies
  JSON-serializable when the rejected input contains `NaN`/`Infinity` literals
  (the old default echoed them back and crashed response rendering into a 500).
- **Task detail reads the right URL param** (1.2): the route segment is `id`,
  not `projectId`; breadcrumbs and the post-delete redirect now derive from
  `task.project_id`. The generic `useParams<{projectId}>` hid the bug from
  TypeScript; a render test now asserts the breadcrumb hrefs.
- **Query cache no longer survives logout** (1.3): `clear()` wipes the
  react-query cache through a Providers-registered bridge, so a second user
  signing in on the same tab never sees the first user's data on first paint.
- **`bootstrap()` no longer logs out on transient errors** (1.4): only 401/403
  clear the persisted session; network failures (status 0) and 5xx keep it —
  WS reconnect + `refetchOnReconnect` recover on their own.
- **WS reconnect reconciles the cache** (1.5): a reconnect after a drop
  invalidates every active scope (the server has no replay cursor, so missed
  events would otherwise leave stale boards indefinitely).
- **Global task list invalidated on task changes** (1.6): WS `task.*` events
  and task mutations now invalidate `["tasks","list"]` (the `/search` page
  key, `queryKeys.tasksListAll`); remotely deleted tasks no longer linger.
- **In-flight token refresh can no longer resurrect a logged-out session**
  (1.7): a session-epoch guard in `tryRefresh` drops rotated tokens when the
  session was cleared/changed mid-flight; `clear()` resets the single-flight
  slot.
- **Attachment quota check runs inside the advisory lock** (audit-3 F1): the
  per-user usage sum was read *before* the `taskflow:quota:{user}` lock was
  taken, so two concurrent uploads could both pass the check on the same stale
  total and collectively exceed `MAX_USER_UPLOAD_BYTES`. Lock → read → check
  → insert now serialises correctly (the lock is held to commit).
- **WebSocket sockets die with the session** (audit-3 F2): the WS endpoint
  only checked token expiry, so a socket established before a logout /
  password-reset kept receiving events until the 30-minute access token
  expired. The connect path now rejects tokens whose `epoch` claim trails
  `user.token_epoch` (4401, mirroring `app/core/deps.py`), and the 30 s scope
  refresh re-reads the user — a revoked or deleted user closes with 4401.
- **Tag conflict arbitration covers the case-insensitive index** (audit-3
  F3): `INSERT … ON CONFLICT DO NOTHING` was targeted at the plain `name`
  constraint only, so a concurrent "Bug"/"bug" pair violated
  `ix_tags_name_lower` and escalated to a generic 409. A bare conflict target
  lets Postgres arbitrate any unique constraint; the re-select converges both
  callers on the winner's tag.
- **PUT /projects/{id} can no longer archive directly** (audit-3 F4):
  `status: "archived"` via update is rejected with 422 — archiving records
  `previous_status` and logs `project.archived`, which a plain field write
  bypassed (a later restore would lose the real pre-archive status). The
  `/archive` endpoint remains the only path.
  The project settings status dropdown no longer offers "archived" either —
  the danger-zone Archive button is the only path there too.

- **Duplicate tags in one request no longer 409** (audit-4 B-P2-1): resolved
  tags are deduped by id before `set_task_tags`, so `["bug", "bug"]` (or case
  variants like `["Bug", "bug"]`, which resolve to the same row) can no longer
  violate the `(task_id, tag_id)` PK on an otherwise valid request; the list
  is also bounded at 50 entries (`Field(max_length=50)`) so one request cannot
  fan out unbounded SELECT/INSERT work.
- **Attachment files die with their parent** (audit-4 B-P2-2): deleting a task
  or project cascades the `attachments` rows away, and the file paths are now
  collected *before* the delete and unlinked after the commit — previously the
  bytes were orphaned on disk forever while the per-user quota (a SUM over
  live rows) silently under-counted them.
- **Archive state machine is guarded** (audit-4 B-P2-3): re-archiving an
  archived project and un-archiving a non-archived one are now no-ops (a
  double-archive used to overwrite `previous_status` and brick the unarchive;
  an unarchive of a completed project silently reset it to active), and
  `PUT /projects/{id}` rejects *any* status transition on an archived project
  (previously only the `"archived"` target — a PUT could bypass the endpoint's
  bookkeeping in the other direction).
- **Retention no longer resurrects dismissed notifications** (audit-4 B-P3-1):
  the daily purge keeps dismissed `deadline`/`overdue` rows whose task still
  exists, is not completed, and sits in a non-archived project — those rows
  are the scan's dedup key, and purging them re-created what the user had
  dismissed (contradicting DEVIATIONS #1).
- **Team rename rejects null/blank names** (audit-4 B-P3-2): `TeamUpdate` now
  has `reject_explicit_null("name")` (a `{"name": null}` PUT used to hit a
  NOT NULL violation and surface as a generic 409), and the service strips
  whitespace before storing.
- **Status changes re-append at the destination column** (audit-4 B-P3-3):
  `PUT /tasks/{id}` and `PATCH /tasks/{id}/status` used to keep the task's
  old column position in the new column; both now take the `(project, status)`
  advisory lock and append at `max(position) + gap`, like `/move` and create.
- **WebSocket handshakes are capped per user** (audit-4 B-P3-4): the
  rate-limit middleware only covers HTTP scopes, so one valid token could open
  unbounded sockets; `ConnectionManager` now enforces
  `MAX_SOCKETS_PER_USER = 5`, with over-cap handshakes closed with 4429.
- **Debounce survives the first "Clear"** (audit-4 F-P2-1): the flush token
  in `useDebouncedValue` was never consumed, so after one flush every later
  keystroke committed with a 0 ms delay — on the board that meant a URL
  rewrite and full query refetch per keystroke.
- **Archived project settings are usable** (audit-4 F-P2-2): the status
  select showed a blank value for archived projects and every save sent
  `status:"archived"` (now a 422). The select shows a disabled "Archived"
  option and saves omit `status` entirely.
- **Invite failures no longer leak unhandled rejections** (audit-4 F-P3-3):
  `MemberTable`'s invite row now catches the `mutateAsync` rejection (the
  draft is preserved; the parent's toast already surfaces the error).
- **Mention insertion can't duplicate the draft** (audit-4 F-P3-4): the caret
  is clamped to the `@` position — moving the caret left of the `@` after
  typing used to splice the whole remainder back in.
- **Contract caps aligned** (audit-4 F-P3-5/6/7): comment textareas cap at
  10 000 (the API limit), subtask titles at 255 (were 200), team names at
  120 (were 80), usernames at 60 (were 40, client-side validation included).
- **Comment cache fixes** (audit-4 F-P3-9): `useUpdateComment` no longer
  refetches right after patching in the authoritative server response;
  `useDeleteComment` invalidates the project task list so the board's
  comment-count chip stops sitting stale; the comments section no longer
  flashes "0 comment(s)" while loading.
- **Performance batch** (audit-5): the global activity feed and the default
  task-list sort gained supporting indexes (`ix_activity_created`,
  `ix_tasks_project_created` — migration `ff158c8312c7`); `attach_info_for`
  collapsed three round-trips into one statement (LEFT JOIN + correlated
  scalar subqueries), shrinking the advisory-lock window that spans every
  task write's response build; `mark_all_read` caps its event snapshot at
  500 rows (the UPDATE still covers all unread rows); the retention job and
  the comment fan-out query were batched/distinct-ed (one status lookup per
  sweep instead of one per row; `DISTINCT user_id` instead of loading every
  comment); the hourly deadline scan selects five columns instead of full
  Task entities; the dead lazy-scan fallback (no callers since the
  read-only-list refactor) was deleted along with its stale doc comment.
- **Accessibility pass on the frontend** (audit-8 a11y, 8 P2 findings fixed,
  no P1s): route changes now move focus to `<main>` (AppShell); the mobile
  nav drawer is a proper modal dialog — focus trap, Escape, focus restore to
  the trigger (shared `useDialogA11y` with `ui/Modal`); the command palette
  and @mention composer expose `role="combobox"` + `aria-expanded` and their
  options leave the tab order; the account-menu trigger announces
  "Account, <username>" and focuses its menu on open; `Field` now wires
  `aria-describedby` to its error/hint paragraphs and `aria-required` to
  required inputs (fixes every form at once); board columns are named
  regions (`aria-labelledby`) and the show-all button exposes
  `aria-expanded`; the board drag handle is a dedicated grip sibling of
  `TaskCard` instead of a `role="button"` wrapper containing its links
  (invalid ARIA) — whole-card pointer dragging and the memo contract are
  preserved. Polish: error toasts use `role="alert"`, auth result states and
  the WS connectivity pill are announced, breadcrumb/nav landmarks are
  labelled, the avatar-group overflow chip says "and N more", decorative
  state icons are hidden from AT, the task-detail tag input has an accessible
  name, and the notifications list mirrors the popover's sr-only "Unread: "
  prefix. Regression tests: `Field.test.tsx` (new), drawer dialog/trap/
  restore tests, palette combobox queries, board grip test updated.
  Deferred (documented, not ignored): result-count live regions, menu
  focusout-close, inline title-edit focus, add/remove announcements — see
  the audit notes; the 25%-opacity input focus ring stays because the
  simultaneous border swap already meets the 3:1 focus-indicator contrast.
- **Overdue/deadline "today" is UTC on every surface** (audit-8 P2-1): the
  server's `?overdue=true` filter, analytics counts, and notification scan
  all use the current UTC calendar day, but the frontend compared against the
  browser-local day — the board filter, search filter, and dashboard
  disagreed with the server for part of every day in non-UTC zones (and the
  overdue notification fired early for western timezones / late for eastern
  ones). `todayIso()` now returns the UTC day; API_CONTRACT.md documents the
  semantics. (Per-user IANA timezones for the scan remain a candidate
  future feature.)
- **Dashboard "Upcoming deadlines" copy matches the backend** (audit-8
  P3-3): the window is 7 days and excludes overdue tasks, so the copy said
  "Next 7 days" and the unreachable "Xd late" rendering branch was removed.
- **`formatRelative` no longer prints "… ago" for future stamps** (audit-8
  P3-4): uses date-fns `addSuffix` ("in 3 hours").
- **Nightly retention purge pinned to UTC** (audit-8 P3-2): `CronTrigger`
  now carries `timezone="UTC"` so a host TZ change or DST transition can
  never shift it.
- **Docs**: DATABASE.md no longer claims TIMESTAMPTZ columns (they are naive
  UTC `TIMESTAMP WITHOUT TIME ZONE`, app-written — audit-8 P3-1); the scan
  subsystem documents why a task that crosses its due date keeps both its
  "Upcoming deadline" and "Task overdue" rows (audit-8 P3-5, deliberate).
- **Request bodies are capped at the ASGI level** (audit-7 F1): FastAPI's
  `max_body_size` (11 MiB — the 10 MiB attachment cap plus margin) wraps the
  request stream and counts bytes as they arrive, so a multi-gigabyte chunked
  upload is rejected with 413 *before* Starlette spools it to a temp file —
  the in-handler size check alone only fired after the whole body had already
  been written to disk.
- **Login no longer leaks account existence via timing** (audit-7 F3): an
  unknown-email login now still pays the bcrypt cost against a fixed dummy
  hash, so response timing matches a wrong-password login for a real account.
- **DEBUG mode warns loudly at startup** (audit-7 F2): DEBUG returns raw
  password-reset/verification tokens in API responses (the test suites rely
  on it), so the app now logs an explicit never-in-production warning on
  boot, and DEPLOYMENT.md states the requirement.
- **Descriptions are capped at 64 KiB** (audit-7 F4): task/project/team
  descriptions were unbounded `Text` columns with no schema cap; they now
  carry `Field(max_length=65536)` (422 on overflow) and the five frontend
  textareas mirror the cap with `maxLength`.
- **Read endpoints are rate-limited** (audit-7 F6): `GET /api/*` (except
  `/api/health`) is capped at 600 req/min/user — generous for interactive
  use, but it stops runaway clients and cheap read amplification (FTS `q`,
  unbounded board reads). New `RATE_LIMIT_READ_PER_MIN` knob wired through
  config, `.env.example`, and compose.
- **WS-token proxy hygiene documented** (audit-7 F5): the access token rides
  in the WS query string; DEPLOYMENT.md now requires any external proxy to
  avoid logging query strings (the app already disables uvicorn's access
  log, logs paths only, and scrubs `token=` from records).
- **Contract/doc drift fixed** (audit-7 contract audit): the authoritative
  contract no longer promises admin project-deletion (owner-only, matching
  the code, tests, and DEVIATIONS #5); username cap corrected to 3–60;
  archive-restore now documents the `previous_status` target; DATABASE.md
  migration order corrected and four real indexes added; docs/API.md board
  ordering made precise; README rate-limiting described as fixed-window
  counters; the stale `1000 * count` position comment in kanban.ts replaced;
  the api.ts header no longer claims every contract endpoint is consumed
  (`/api/tags` and `/api/health` are not).
- **"Clear filters" clears the text query** (audit-6 F1): on the search page
  the pending debounce resurrected the cleared query into the URL (and the
  input) — `useDebouncedValue` gained a `reset(next)` that commits
  immediately, called by Clear alongside the URL update.
- **Archived project status select is disabled** (audit-6 F2): it stayed
  editable, so picking a status produced a permanently divergent,
  unsavable form (the save omits `status` when archived).
- **Comment header count is the server total** (audit-6 F3): the comments
  cache now carries `{items, total}` — a >100-comment task used to show
  "100 comment(s)" while the board chip showed the real count.
- **Tag input caps at 50** (audit-6 F4, the backend's `max_length`): beyond
  the cap the input disables with an explanation instead of letting every
  save fail with an opaque 422.
- **Avatar URL input caps at 500** (audit-6 F5, same family as the other
  contract caps).
- **Upload control shows a keyboard focus ring** (audit-6 F6): the sr-only
  file input is tabbable but its label had no `focus-within` styling.
- **Unread notifications are announced** (audit-6 F7): screen-reader users
  now hear "Unread:" before the title (the tint/weight/dot are visual-only).
- **Backend doc/comment accuracy pass** (audit-6): the mark-all event cap,
  the reposition autoflush rationale, and three stale "lazy scan" references
  (DEPLOYMENT.md included) were corrected; the retention sweep chunks its
  IN-list so a huge backlog can't abort the whole night's cleanup.

### Added

- **Scheduled deadline/overdue notifications** (2.3): hourly in-process
  APScheduler sweep over all users, a unique index on
  `(user_id, type, link)` (migration `3d8b2f9a1c64`, collapses pre-existing
  duplicates first) and dialect-aware `ON CONFLICT DO NOTHING` inserts; the
  lazy list-endpoint scan stays as an idempotent fallback.
- **@mention notifications** (2.5): `@username` extraction on comment create,
  case-insensitive resolution against project members, author excluded,
  non-member mentions silently ignored; `mention` notifications fan out over
  the WS outbox like every other directed event.
- **Proxy-aware client IPs** (2.6): uvicorn runs with `--proxy-headers`
  always; `TRUSTED_PROXY_CIDRS` gates `--forwarded-allow-ips` (unset = trust
  loopback only), so the rate limiter and audit logs see real client IPs
  behind Caddy/nginx/Traefik instead of the proxy.
- **Attachment hardening** (2.7): magic-byte verification against the
  declared MIME (415 on mismatch), per-user `MAX_USER_UPLOAD_BYTES` storage
  quota (413), and chunked streaming writes instead of whole-file buffering.
- **+45 backend tests** (session lifecycle, notification scan, mentions,
  attachment hardening, proxy headers).
- **resend-verification coverage** (audit-3 F5): fresh single-use token is
  actually usable, verified users get an ok-only no-op (state never leaks),
  and the endpoint requires authentication.
- **Subtask deletion asks first** (audit-3 F7): the checklist delete button
  opens the same confirm dialog the comments and attachments sections use —
  previously one click removed the item for everyone — and toggling one row
  no longer freezes the whole checklist (per-row pending flag).
- **Comments/Attachments show load errors** (audit-3 F8): a failed fetch now
  renders the inline error + retry (SubtaskSection's existing pattern) instead
  of silently looking like an empty section.
- **Input caps match the API contract** (audit-3 F9): task title 200 → 255,
  project name 120 → 160 in the create/edit forms — the UI no longer rejects
  values the backend accepts.
- **Comment mutations invalidate only what they affect** (audit-3 F11):
  `useAddComment` refreshed the raw `["tasks"]` prefix (every cached board in
  the app); it now scopes to the task's own project board plus the global
  list keys.

### Changed

- **Refresh rotation is atomic and fail-closed** (2.1): rotation consumes the
  old token with Redis `SET NX`, so two concurrent replays of a stolen token
  yield one 200 and one 401; Redis errors reject the refresh instead of
  silently falling back to the in-memory store.
- **Access tokens die on logout / password reset** (2.2): JWTs carry the
  issuance epoch and `get_current_user` rejects tokens minted before the
  current epoch bump. Documented trade-off (signs out every device):
  DEVIATIONS #14.
- **Auth/config hardening bundle** (2.8): logout verifies the refresh token
  belongs to the caller; register conflicts return one unified 409;
  `SECRET_KEY` fails fast under 32 characters; CORS `allow_credentials` off
  (Bearer auth needs no cookies); module-level Redis clients close on
  shutdown.
- **Compose passes `SMTP_*` through** (2.4) with `${VAR:-}` defaults;
  `.env.example`, DEPLOYMENT.md and SETUP.md document delivery (empty
  `SMTP_HOST` logs mail to stdout; STARTTLS/587 only).
- **CI pipeline** (3.1): `.github/workflows/ci.yml` with backend
  (ruff + mypy + pytest with coverage), frontend (eslint + `tsc --noEmit` +
  vitest), `docker compose build`, and a scenario-smoke job that boots the
  compose stack with `DEBUG=true`, waits on `/api/health` and runs
  `scripts/scenario.py`.
- **Quality tooling** (3.2): backend `ruff` / `mypy` / `pytest-cov` pinned in
  `requirements-dev.txt` with minimal config in `backend/pyproject.toml`
  (mypy now passes at zero errors on `app/`; ruff selection ignores only
  `B008`, the FastAPI `Depends()` idiom); frontend `npm run typecheck` and
  `npm run coverage` (`@vitest/coverage-v8`).

### Changed

- **Sample env ships `DEBUG=false`** (1.8) with a warning comment; the deploy
  checklist leads with it and the README quick start warns about the
  account-takeover exposure of `DEBUG=true`.
- **Doc drift corrected** (1.9): `comment.created` → `comment.new` in README
  and API docs; `docs/DATABASE.md` regenerated against models + both
  migrations (column names, `users.token_epoch`, `notifications.is_dismissed`,
  `activity_logs.team_id`, index list), and the false "mentions parsed"
  comment claim removed.

### Added (Batch 3 — quality & ops)

- **Migration drift gate** (3.3): `scripts/check_migrations.sh` boots a
  throwaway `postgres:16-alpine`, applies every migration, then runs
  `alembic check` (empty-diff assertion, `compare_metadata` fallback) so a
  model change without a migration fails CI; wired as the `migration-drift`
  job in `ci.yml`.
- **Browser E2E suite** (3.4): `frontend/e2e/` — 7 Playwright specs driving
  the real UI against the live compose stack: golden path with mouse-drag
  kanban move + reload persistence, task-delete redirect (the 1.2 dead end),
  two-context realtime WS updates, 401→silent-refresh and dead-session→login
  redirect, auth redirects. Specs self-provision (unique users/projects) and
  self-pace against the auth rate limit; wired as the `e2e` CI job.
- **Frontend unit test expansion** (3.5): `useWebSocket` hook (13 tests:
  connect/reconnect/backoff, event dispatch, auth integration), RBAC utils
  (93), `BoardView` drag-drop seam (13 — captures the real `onDragEnd` via a
  mocked `DragDropContext` and drives synthetic `DropResult`s through
  `planTaskMoveByIds`), file utils (50). Suite now 221 tests.
- **Backup & restore scripts** (3.6): `scripts/backup.sh` (pg_dump -Fc via
  `docker compose exec`, upload to the backend, `--out`/`--keep` retention,
  cron-safe) and `scripts/restore.sh` (explicit dump path,
  `pg_restore --clean --if-exists --no-owner`, optional `--uploads`,
  type-confirmation, non-TTY refusal); cron/systemd-timer recipes and a
  verified scratch-DB restore drill documented in `docs/DEPLOYMENT.md`.

### Changed (Batch 3 — quality & ops)

- **Deploy hardening** (3.7): `deploy.sh` fails loudly on a failed
  `git pull`, smoke-tests `/api/health` after `docker compose up`,
  `--smoke` runs the full §14 scenario, `--backup` takes a pre-deploy dump.
- **ESLint ignores Playwright artifacts** (`test-results/`,
  `playwright-report/`, `blob-report/`, `.ms-playwright/`) so a local browser
  dir can never pollute the lint gate.

### Changed (Batch 4 — performance, wave 1)

- **Index-serving user lookups** (4.1): usernames are normalized to lowercase
  on write; `get_by_email`/`get_by_username` and @mention resolution compare
  columns directly instead of `lower(col) = $1` (which forced full scans).
  Migration `a7c4e1f9d2b8` lowercases legacy rows (idempotent); the unique
  index now serves every login/register/forgot/mention lookup.
- **Notification indexes** (4.6): `(user_id, type)` (deadline/overdue scan
  dedup) and `(user_id, is_dismissed, created_at)` (listing/count query,
  EXPLAIN-verified backward index scan); existing unique index untouched.
- **Analytics pushed into SQL** (4.2): all four endpoints aggregate with
  `count`/`sum(case(...))`/`GROUP BY` in the new
  `repositories/analytics_repo.py` instead of loading full ORM rows; the team
  roll-up is one `GROUP BY assigned_user_id` pass (was O(users × tasks));
  week buckets are dialect-aware (Postgres `date_trunc` / SQLite weekday
  arithmetic) with identical UTC semantics; response shapes byte-identical.
- **`GET /api/teams` N+1 eliminated** (4.3): one grouped member query per
  page via `build_team_outs`, mirroring `members_for_projects`; response
  shape unchanged.
- **Full-text search** (4.5): generated `tsvector` column on tasks (title
  weight 'A', description 'B') + GIN index (migration `a7c2e9f41b83`),
  `websearch_to_tsquery` matching and `ts_rank` relevance ordering on
  PostgreSQL; the escaped-LIKE path remains as the SQLite/fallback dialect.
  Verified with EXPLAIN (bitmap index scan) and a real-DB ranking drill.
- **Migration chain + drift gate integration**: the two parallel Batch-4
  migrations rewired into one chain (`3d8b2f9a1c64` → `a7c4e1f9d2b8` →
  `a7c2e9f41b83`); `migrations/env.py` gained an `include_object` filter so
  the deliberately-unmapped FTS column doesn't read as drift; the
  case-normalization downgrade is now `IF EXISTS`-guarded.
- **+21 backend tests** (case normalization 5, analytics 9, teams/search 7):
  suite 107 → 128.

### Changed (Batch 4 — performance, wave 2)

- **Kanban positions are race-free and self-healing** (4.4): moves and
  creates take a transaction-scoped PostgreSQL advisory lock per
  `(project, status)`; the client float becomes a slot hint and the server
  persists a position recomputed between the destination column's real
  neighbours; columns renormalize to 1000-spacing when gaps collapse below
  1e-6; creates append at `max(position) + 1000` (the old `1000 * count`
  collided under concurrency). Wire shape unchanged; `API_CONTRACT.md`
  §Kanban updated and DEVIATIONS #18 added. Lock is a documented no-op on
  SQLite; verified live against Postgres.
- **Board churn cut** (4.7b): `TaskCard` is memoized (call sites already
  pass cache-stable props — audited, no fixes needed) and the board search
  input debounces the applied filter at 300 ms while staying instant.
- **WS invalidation storm fixed** (4.7c): task events coalesce into one
  trailing-edge invalidation pass per project per ~500 ms window (optimistic
  cache patches stay synchronous); `analyticsAll` dropped from per-task
  events (60 s staleTime covers them); reconnect reconciliation untouched.
- **Comments show the recent ones** (4.8): `useTaskDetail` fetches the last
  page computed from the envelope `total` (single fetch when ≤ 100), so
  >100-comment tasks show the newest 100 with the composer at the bottom.
- **Huge boards capped** (4.8): each kanban column renders at most 50 cards
  with a per-column "Show all (N)" / "Show less" toggle; the cap slices a
  prefix so drag resolution is unaffected.
- **Flaky test fixed**: the overdue-scan hardening tests used local
  `date.today()` against the scan's UTC classification (flapped between
  local/UTC midnight); now UTC-consistent.
- **+15 backend tests** (positions: recompute, renormalization, create
  no-collision, lock compile/scoping) and **+15 frontend tests** (coalescing,
  comment pagination boundaries, column cap, memo): backend 128 → 137,
  frontend 221 → 236.

### Added (Batch 5 — product gaps & polish)

- **Notification state is now realtime** (5.2): mark-read / mark-all-read /
  delete emit directed `notification.updated` / `notification.deleted`
  events over the outbox; clients patch the list and unread badge live
  (contract §WebSocket updated).
- **Request timeouts** (5.7): every API request carries a 15 s
  `AbortSignal.timeout` (20 s for refresh exchanges), composed with caller
  signals; timeouts surface as the existing transient error shape (status 0,
  session preserved).
- **App-router scaffolding** (5.7): `global-error.tsx` (root-layout crash
  boundary with its own html/body + theme init), `(app)/loading.tsx`
  skeletons for every authenticated segment, and `metadata` on the ten
  pages that lacked it (plus a double-brand fix on search).
- **Compose hardening & supply chain** (5.6): per-service CPU/memory
  limits, `no-new-privileges`, `cap_drop: ALL` (postgres/redis keep an
  empirically verified 6-cap minimum for their root→user hand-off),
  `read_only` rootfs with targeted tmpfs; images pinned by digest with
  Dependabot (docker/npm/pip/github-actions, weekly, grouped minors);
  Redis runs AOF `everysec` (closes the revoked-refresh-token resurrection
  window from ≥60 s to ~1 s).
- **Single-worker guardrail** (5.8): the backend entrypoint pins
  `--workers 1` with a rationale comment; DEPLOYMENT.md item 8 now leads
  with "multi-worker BREAKS WS fan-out without a relay".
- **Invite limitation documented** (5.1): projects/teams add existing users
  by email only (404 on unknown emails); README, API_CONTRACT and
  DEVIATIONS #19 state it explicitly instead of a pending-invitation flow.
- **+14 backend tests** (notification events 7, outbox shutdown 3, partial
  index 4) and **+23 frontend tests** (global-error, metadata smoke, api
  timeouts/refresh semantics, filter honesty, WS events): backend 137 →
  151, frontend 236 → 264.

### Changed (Batch 5 — product gaps & polish)

- **Outbox shutdown drains** (5.9): pending dispatch tasks are awaited with
  a 5 s timeout before the remainder is cancelled (was: cancelled
  immediately) — this makes the 0.2.0 changelog's "drains" claim accurate.
- **Dead code removed** (5.7): `canViewProject`, chart color constants,
  `DotBadge`, `getApiUrl`, two validation helpers, two auth hooks, and
  provably-unconsumed analytics fields.
- **Error states** (5.3): the three remaining query-error swallows
  (dashboard weekly chart, project ActivityTab, team-detail project list)
  now show per-section InlineError + retry instead of fake empty states.
- **Toaster** (5.5): removed the wrapper `aria-live` that double-announced
  every toast (rows are already `role="status"` live regions).
- **Notification filters are honest** (5.7): the endpoint has no `type`
  param, so the view now states how many items on the page the display
  filters hide, with an explicit all-hidden empty state.
- **`docs/DATABASE.md`** regenerated for Batch 4/5 schema: `search_vector`
  + GIN, notification indexes incl. the partial unique key, lowercase
  usernames, and the mentions-parsing note (implemented in Batch 2).

### Fixed (Batch 5 — found by the hardened-stack scenario run)

- **Second kanban move no longer 409s**: the blanket unique index
  `uq_notifications_user_type_link` collided with every REPEATABLE
  notification type (e.g. moving a task twice notified the assignee twice
  with identical `(user, type, link)` → UniqueViolation → 409 on the move).
  The index is now PARTIAL — unique only for `deadline`/`overdue`, the types
  the scan inserts idempotently (migration `b1d5e8f30a92`; scheduler
  ON CONFLICT targets it on both dialects). Verified: the scenario's
  two-step move persists both notifications.
- **Scan WS events were silently lost on Postgres**: `INSERT ... RETURNING`
  via SQLAlchemy reports `rowcount = -1` and an empty result proxy on
  psycopg3, so the scan's suppression check was true on every insert and
  `notification.new` was never emitted for deadline/overdue rows. Suppression
  is now detected via `inserted_primary_key is None` (Postgres branch);
  SQLite keeps the accurate rowcount check.
- **Acceptance scenario updated for server-authoritative positions** (4.4):
  the stale `hero.position + 100` expectation now asserts the recomputed
  empty-column position plus a column-ordering check. **Scenario: 37/37.**

### Added (Batch 6 — product features & UX expansion)

- **Subtasks (per-task checklists)**: `subtasks` table (migration
  `d6f8a1c37e92`) + `GET/POST /api/tasks/{id}/subtasks`,
  `PATCH/DELETE /api/tasks/{id}/subtasks/{sid}` (viewer reads, members write);
  `SubtaskSection` UI with `{done}/{total}` progress, Enter-to-add, toggle and
  delete. REST-only — no WS events (DEVIATIONS #22).
- **Task duplication**: `POST /api/tasks/{id}/duplicate` (201) copies
  title (+" (copy)"), description, priority, due date, tags and status; the
  assignee is kept only if still a project member; the copy lands at the end
  of the same column under the existing advisory-lock machinery. Menu items on
  the task detail page and the board kebab.
- **Comment editing**: `PUT /api/comments/{id}` (author or project admin+),
  `comments.edited_at` (same migration), mention re-parse with re-notification
  (editor excluded), `comment.updated` activity row + WS event; inline editor
  in the UI with an "· edited" marker.
- **Global tag listing**: `GET /api/tags` (optional `?project_id=`), scoped to
  projects the caller can access, deduped by name.
- **Profile editing**: `PATCH /api/auth/me` (username/avatar_url; 409 on
  username clash, 422 on empty) + `POST /api/auth/resend-verification`
  (always-200, no enumeration); editable profile form with validation, avatar
  preview/removal and a resend button for unverified accounts.
- **Command palette** (`Cmd/Ctrl+K`): nav + active projects (from cache) +
  "Mark all notifications read", fuzzy matching, full keyboard support and ARIA
  listbox semantics.
- **Notifications bell popover**: unread badge (99+ cap), latest five,
  row-click marks-read-then-navigates, "Mark all read", "View all".
- **Global activity page** (`/activity`): human-readable sentences with actor,
  metadata, relative timestamps and project/task links; project filter;
  "Load more". Sidebar entry added.
- **Search filter matrix**: project (page_size bug fixed), assignee (incl.
  "Unassigned", derived from project members), priority chips, due-date range,
  overdue toggle, sort/order, URL deep-links from the dashboard, "Clear
  filters"; dishonest page-local status counts removed.
- **Server-side notification type filters**: `GET /api/notifications?type=` csv
  (unknown/empty → 422) with matching chips on the notifications page; the
  dead client-side "notification display filters" in Settings were removed
  (settings store persisted-version bumped to 2).
- **Activity `task_id` filter**: `GET /api/activity?task_id=` (404 on
  missing/inaccessible) + `ix_activity_task` index.
- **+58 backend tests** (209 total) and **+65 frontend tests** (329 total):
  subtasks, duplicate, archived read-only writes, comment editing, auth
  profile, logout epoch, notification type filter, activity task filter,
  subtask/mention/edit/duplicate UI, command palette, popover, activity view,
  search filters, profile editing, team leave, team-card meta.

### Changed (Batch 6)

- **Archived projects are read-only** (product decision, DEVIATIONS #20):
  every task/comment/attachment write returns 409 ("This project is archived —
  unarchive it to make changes.") after the RBAC check; unarchiving restores
  writes. Two existing test fixtures reordered to create tasks before
  archiving (behaviour under test unchanged).
- **Logout always bumps the token epoch** (DEVIATIONS #21): previously a
  garbage/stale/revoked refresh token returned early and left access tokens
  alive up to their 30-minute TTL.
- **Tag upsert race fixed**: `get_or_create_tags` inserts via dialect-aware
  `ON CONFLICT DO NOTHING` and re-selects, so concurrent creators adopt each
  other's rows instead of surfacing a generic 409.
- **WS auth hardening**: a non-integer `sub` claim is a clean 4401 close
  instead of an unhandled `int()` crash.
- **Analytics `recent_activity` team scoping** now mirrors `GET /api/activity`
  (team rows + project-less viewer rows appear).
- **Team cards filled out**: your role badge (owner/admin/member), per-team
  project count (from the shared projects query — hidden until loaded, never
  a fake 0), member count and created date in a meta footer; the kebab reveal
  moved from React hover state to pure CSS (`group-hover`), matching
  ProjectCard.
- **Board filters persist in the URL** (q/priority/assignee/tag/overdue,
  canonical order, `router.replace`); the board page gained the `<Suspense>`
  wrapper `useSearchParams` requires in prerendered routes.
- **Move toast has Undo** (replays the pre-move status/position); toasts grew
  an optional action button with extended lifetime.
- **Backend image bumped to Python 3.13** (was 3.12-slim) — matches the CI
  gate, the mypy target and the dev venv.
- **CI**: concurrency group with cancel-in-progress; the migration-drift job
  now installs Python + backend deps before `check_migrations.sh` (it was
  broken — no alembic on PATH); `timeout-minutes` on every job.
- **Docs**: `API_CONTRACT.md` + `docs/API.md` document every Batch 6 endpoint,
  the archived-read-only rule and `comment.updated`; `docs/DATABASE.md` covers
  the new table/columns/indexes and migration chain; `docs/TESTING.md` §3.1/§4
  de-referenced the deleted planning docs, dropped the obsolete "CI job steps"
  paste block and corrected the job count (six); `docs/DEPLOYMENT.md` roll-back
  section now matches reality (untagged `:latest` builds); test counts
  refreshed everywhere (209/329).

### Fixed (Batch 6)

- **Search project labels**: `useProjects()` defaulted to `page_size: 20`, so
  users with more projects saw raw "Project {id}" fallback labels in the
  project filter — now fetched with a large page and resolved correctly.
- **Logout with an invalid refresh token** no longer leaves the access token
  usable (see Changed).
- **Mobile search** now closes on route change (was sticky).

### Added (team description)

- **Team descriptions**: `teams.description` (nullable, same shape as
  `projects.description`) — settable at creation, editable from the team
  settings form (partial `PUT`; only provided fields are applied,
  `description: null` clears it, empty body is a 422), shown on team cards
  (two-line clamp) and in every team response. Migration `e7b3c9a24d15`.
  +7 backend tests (216 total), +2 frontend tests (331 total).

### Added (MCP server)

- **MCP server for AI agents**, published as its own repository
  ([`taskflow-mcp`](https://github.com/lorenzoamantea1/taskflow-mcp)): 22
  stdio tools over the REST API (projects, tasks, Kanban `move_task` with
  float-position midpoint math, comments, subtasks, teams, activity,
  analytics), lazy login with automatic re-auth on 401, credentials via
  `TASKFLOW_*` env vars only, API errors surfaced as tool errors with their
  HTTP status. Its own venv + packaging (`taskflow-mcp` console script) and
  20 unit tests against a mocked API. Verified with a live stdio session
  (real subprocess + official MCP client) against the running stack: create →
  move → comment → activity round-trip. Integration guide:
  [`docs/MCP.md`](docs/MCP.md).
- **`/mcp` page** in the web app (sidebar → "MCP"): the setup guide in-app —
  what the server is, install/run commands, Claude Desktop + Claude Code
  configs and env-var table pre-filled with *this* instance's API URL, the
  full 22-tool reference grouped by area, and security notes. Copy buttons on
  every snippet (toast-confirmed, error toast when the browser blocks the
  clipboard). +5 frontend tests (336 total); verified in a real browser
  (login → nav link → render → clipboard round-trip).
- **Harness coverage** on the `/mcp` page and in both repos' MCP docs: the
  connect guide now documents DeepSeek Harness (configuration-only bundle
  around `@deepseek-ai/dsh-mcp-client`, stdio transport), Pi
  (`~/.pi/agent/mcp.json` or `pi mcp add`) and Hermes (`~/.hermes/config.yaml`
  `mcp_servers`, with `${VAR}` secret substitution from `~/.hermes/.env`),
  alongside Claude Desktop and Claude Code — one card per harness with its
  native config shape. +3 frontend tests (337 total).
- **`/mcp` harness dropdowns**: each harness is now a disclosure row —
  brand logo (served from `frontend/public/mcp-logos/`), name, one-line
  tagline and chevron — collapsing its native config behind a click
  (aria-expanded/controls, app focus-visible styling). +1 frontend test
  (338 total); logo loading and both states verified in a real browser.
- **Phase-1 cleanup (backend)**: missing FK indexes added
  (`tasks.created_by_id`, `comments.user_id`) plus `tokens.expires_at` and a
  case-insensitive unique index on `lower(tags.name)` — tag lookups were seq
  scans, and case-variant duplicates are merged first (migration
  `c3f8a1e9d470`). The rate limiter now logs its Redis fail-open fallback
  (throttled) and answers 429 with `Retry-After`; a daily retention job purges
  consumed/expired tokens, dismissed notifications >30d and activity logs
  >180d. `GET /api/notifications` is read-only again (the lazy scan is gone;
  DEVIATIONS #1/#9 updated). Team invites are validated before the team row
  exists (422 lists every unknown email); the teams list paginates in SQL.
  Shared helpers replace copy-paste: `services/guards.require_project_active`
  (3 verbatim copies), the `reject_explicit_null` validator factory (3),
  `api/_filters.parse_csv_enum` (3 hand-rolled CSV parsers),
  `project_repo.teams_page`. Dead code removed (`Role`, `TSVECTOR_EXPRESSION`,
  `project_repo.team_members`, a stale noqa); `utcnow` has one definition;
  the projects list validates `priority` and uses the standard envelope.
  216 backend tests, ruff + mypy clean.
- **Phase-2 loop (backend, batch 2)**: the task-scoped write guard —
  minimum-role RBAC plus the archived-project 409 — moved into
  `guards.require_task_write`, replacing the `task_access` +
  `require_project_active` pair repeated across task, comment and
  attachment services (audit M5). Comment/mention fan-out now goes
  through `notification_service.create_many`: one flush per batch
  instead of one per recipient, with identical outbox events (audit M8).
  `GET /api/projects/{id}/activity` now pages through
  `activity_repo.list_activity/count_activity` with the standard
  `paginate_params` clamping instead of a hand-rolled count/select
  (audit M6); wire shape unchanged.
- **Phase-2 loop (frontend, batch 1)**: activity phrasing has one source —
  `activitySentence` moved into `utils/labels.ts` and `describeActivityParts`
  now derives from it, so Activity, Dashboard and Project detail tell the
  same story (audit D1); the actor+sentence run is a shared `ActivitySentence`
  component (D2). Detail views share `resourceErrorMessage` /
  `isMissingOrForbidden` for the 404/403 access-neutral message (D5).
  TeamDetailView gained the synced-form resync the other detail views kept
  (a stale local copy could overwrite a teammate's rename) and renders an
  ErrorState instead of a blank page when a refetch 404s (D4/W4), with new
  unit tests for both plus the errors helper (347 vitest tests).
- **Phase-1 cleanup (frontend)**: single nav source (`shell/nav.ts`) fixing
  command-palette drift (it had lost /activity and /mcp); `useDebouncedValue`
  hook (with an imperative flush for the Clear-filters buttons) replaces three
  hand-rolled ref+setTimeout blocks; `StatCard` gains a whole-card `href`
  variant, deleting DashboardView's duplicated `StatLink`; the project status
  dot map consolidates into `labels.ts`; hand-rolled progress bars use the
  shared `ProgressBar`; Toaster moves to semantic tokens; dead code removed
  (`describeActivity`, `.btn-link`, the inert `cacheComponents` flag).
  +2 frontend tests (340 total).
- **`/mcp` tool reference as an invisible table**: one borderless table for
  all five groups (group titles as spanner rows, tool names as row headers)
  so the name, parameter and description columns line up across the whole
  reference instead of jittering per row; rows sit tight while the group
  titles keep the extra room above them.

## [0.4.0] — 2026-12-09

UI redesign, "Drafting Table" language (historical spec).
Phases 1–4 complete.

### Added (phase 4)
- Reduced-motion verification probe (`ui-review/rm-probe.mjs`): CDP capture of
  the dashboard under normal vs `prefers-reduced-motion: reduce`; the hashes
  differ, proving the shimmer/entrance motion collapses under the preference.
- ≥40px touch targets for topbar icon-buttons, the drawer trigger and drawer
  nav rows on coarse pointers (32px from `sm:` up), per the a11y checklist.

### Changed (phase 4)
- Deprecated `slate-*`/`indigo-*`/`sky-*`/`violet-*` ramp aliases deleted from
  the theme after a grep of `src/` returned zero matches; the last legacy
  files (root/app layouts, `Modal`, `Toaster`, `TagInput`, `RichText`) now use
  semantic tokens only. Dead `STATUS_BADGE` export removed.

### Added (phase 3)
- Kanban board rebuilt to spec: horizontal snap-scroll columns (288px desktop,
  85vw mobile with next-column peek), per-column internal scroll, accent
  drag-over tint, an accent drop-slot line inside the drag placeholder, a
  one-per-session keyboard hint ("focus a card and press Space, then arrow
  keys"), and an indeterminate progress hairline while a move is saving.
- Analytics rebuilt: priority donut with legend, status bar-list, throughput
  trio and team workload table, all painted from one token-derived chart
  palette that re-resolves on theme flip.
- Keyboard drag verified end to end in a real browser (`ui-review/kbd-dnd.mjs`
  CDP probe) plus a render test guarding the focusable drag handle.

### Added
- Semantic token layer: canvas/surface/ink/line ramp plus status and priority
  text/tint/dot pairs, light and dark values, all WCAG-verified by a new
  contrast test suite (text ≥ 4.5:1, dots ≥ 3:1 on surface).
- Rebuilt app shell: 240px grouped sidebar (Workspace / You) with accent
  active-rail and unread chips; 56px topbar with live indicator and unified
  theme/bell/avatar cluster; mobile drawer now `inert` + `aria-hidden` while
  closed and keeps its scrim, Escape and focus-return behavior.
- New primitives: `Icon` wrapper (1.75 stroke), `DotBadge` / `CountChip`,
  `AvatarGroup`, underline `Tabs`, `InlineEmpty` / `InlineError` section
  states, `Segmented`, `Menu`, and a shared `MemberTable` used by project and
  team detail (replaces duplicated member-management markup).
- Landing page hero gains a live-looking mock board panel.

### Changed
- Type scale (micro / caption / ui / body / stat) with IBM Plex Sans and Mono;
  tabular figures for every numeric readout.
- All core flows restyled onto the tokens: dashboard, projects grid + list,
  project / task / team detail, notifications, profile, settings, search, the
  auth suite and landing.
- Button hierarchy: ink-inverted primary, secondary-danger for destructive
  entry points, solid red reserved for the final action inside ConfirmDialog;
  every destructive flow now routes through ConfirmDialog.
- Status / priority badges and dots are meaning-keyed, fixing the Backlog vs
  To Do dot collision from the old palette.
- Per-section loading, empty and error states across all core flows; tables
  gained `scope="col"` headers.
- Kanban task cards: 2-line clamped title, tag cap with `+n` overflow chip,
  mono counters, priority dot+label and 20px assignee avatar; overdue cards
  carry a 2px danger left rail and a danger-tinted due chip instead of an
  all-over red border.
- Dashboard "Completed per week" chart uses the shared theme-aware chart
  components (dynamic import) instead of an inline hex-styled Recharts block.

## [0.3.0] — 2026-12-09

Second UI polish pass: motion, micro-interactions, accessibility and
consistency across the app.

### Added
- Entrance motion for overlays: dialogs, confirm dialogs, the account menu
  and toasts fade/scale in; everything collapses under
  `prefers-reduced-motion` (global rule, not per-component).
- Keyboard: `/` focuses the topbar search from anywhere (kbd hint inside the
  field, Escape blurs it) and a skip-to-content link opens the app shell.
- Mobile drawer a11y: Escape closes the sidebar, focus lands inside on open,
  background scroll locks, and navigating dismisses the drawer.
- Settings theme picker is a segmented System/Light/Dark control with icons;
  resetting preferences now confirms with a toast.
- Projects "List" view is a real compact row (name, badges, progress,
  deadline, avatars, icon actions) instead of stacked grid cards, with a
  matching row skeleton while loading.
- Kanban: empty columns show a dashed "No tasks"/"No matches" hint, dragged
  cards lift with a shadow, and draggable cards get a grab cursor.
- Unread notifications get a dot on their type icon; the active sidebar item
  gets an accent bar; the sidebar footer links to the profile with an avatar.
- Custom favicon (ink kanban mark at 16/32/48) replacing the Next.js
  default, plus per-scheme `theme-color` viewport meta.

### Changed
- Skeletons shimmer instead of pulsing; buttons get a subtle press scale and
  interactive cards a slight hover lift.
- Native checkboxes/radios use the accent color; `appearance-none` selects
  get a theme-aware chevron (they previously rendered without any dropdown
  indicator).
- Thin, theme-aware scrollbars; balanced heading wrap.
- Dashboard "Recent activity" uses the shared Avatar component (real avatars
  instead of initials-only circles); all loading placeholders use the
  shimmer skeleton.
- Auth and landing screens get a soft radial glow; feature-card icons tint on
  hover; unused Next.js boilerplate SVGs removed from `public/`.

## [0.2.0] — 2026-12-09

Security hardening, correctness fixes and deployment polish from a
whole-codebase + docker review.

### Security
- Linking a project to a team now requires the caller to be a member of that
  team — previously any user could force a project onto an arbitrary team and
  hand all its members access (`project_service._assert_can_link_team`).
- WebSocket scope is no longer frozen at connect time: live sockets
  re-resolve their accessible projects every ≤30 s and are closed with 4401
  when the access token expires (DEVIATIONS #13).
- Password reset revokes every outstanding refresh token (per-user
  `token_epoch` carried in refresh claims) and burns other unused
  reset/verification tokens.
- WS auth failures now actually deliver close code 4401 (accept-then-close);
  before, the pre-accept close surfaced as HTTP 403 / browser code 1006.
- Access tokens no longer leak into container logs: uvicorn's access log is
  disabled (the WS token rides in the query string); RequestLogMiddleware
  covers HTTP requests without query strings.
- Docker build context no longer bakes `backend/.env` / `frontend/.env.local`
  into images (`.dockerignore` only excluded the root `.env` before).
- LIKE search patterns escape `%`/`_` wildcards (a `q` of `%` no longer
  matches everything).

### Fixed
- Frontend: dragging a kanban card **with any filter active** PATCHed the
  wrong (hidden) task — move plans are now id/neighbour-based
  (`planTaskMoveByIds`) with a regression test.
- Frontend: analytics treated 0..1 ratios as 0–100 percentages (progress
  bars ~0%, overdue "0%", red tone unreachable).
- Frontend: comment/attachment delete buttons shown to plain members (backend
  403s) — now gated by `canManageContent` (admin+).
- Frontend: ProjectCard "Settings" gear landed on the wrong tab (`?tab=` is
  now read); edit forms kept stale state after realtime updates and could
  overwrite teammates' edits; Projects/Search lists had no pagination;
  search debounce leaked timers; toasts could outlive their dismiss time
  (timer churn); theme toggle mislabelled system mode; attachment download
  revoked object URLs too early and used `window.alert`.
- Backend: passwords >72 bytes crashed register/reset with a 500 (bcrypt
  limit) — now a clean 422.
- Backend: explicit `null` on required update fields returned a generic 409 —
  now 422.
- Backend: case-differing duplicate usernames could 500 later lookups
  (`MultipleResultsFound`) — lookups are race-tolerant now.
- Backend: deadline/overdue notifications reappeared after deletion (the lazy
  scan now deduplicates against soft-dismissed rows) and the scan ignored
  archived projects despite its docstring.
- Backend: audit rows without a project reference (`team.*`, `project.deleted`)
  were invisible from every endpoint — the global feed now surfaces team rows
  to team members and reference-less rows to their actor.
- Backend: archived projects appeared in the default project listing — they
  are hidden unless `?status=` is passed explicitly.
- Backend: attachment file/DB operations are commit-safe (temp-file upload +
  post-commit rename, unlink only after the delete commits, 404 when a stored
  file is missing).
- Backend: synchronous SMTP sends no longer block the event loop.

### Added
- `/api/health` probes the database (`SELECT 1`, 503 when unreachable) so
  orchestrators don't route traffic to a backend without its DB; graceful
  shutdown drains WS dispatch tasks, closes sockets and disposes the pool.
- Container HEALTHCHECKs for backend and frontend; compose starts the
  frontend only once the backend is healthy.
- Log rotation (json-file, 10 MB × 3) on every compose service; Postgres
  `shm_size: 128mb`.
- `CORS_ORIGINS` is configurable through compose; `POSTGRES_PASSWORD` is now
  mandatory (fails fast like `SECRET_KEY`).
- Route-level `error.tsx` / `not-found.tsx` boundaries; modal focus trap +
  `ConfirmDialog` keyboard support + `aria-describedby`; tabs downgraded to a
  correct `aria-pressed` group; team selector in the project create/settings
  forms; pagination wired into Projects and Search.
- Migration `f72c43aa66c9`: `activity_logs.team_id`, `notifications.is_dismissed`,
  `users.token_epoch` (applied and verified on Postgres 16 with existing rows).
- 14 backend hardening regression tests (`tests/test_hardening.py`; suite now
  55) and new frontend tests (kanban filter regression, percent scale; suite
  now 42).

### Changed
- Middleware order: CORS outermost, then request log, security headers, rate
  limit — 429/error responses now carry CORS + security headers and appear in
  the request log.
- Removed the unused `email-validator` dependency (custom regex validator is
  used; see DEVIATIONS #2).
- DEVIATIONS.md expanded to 13 entries; README / DEPLOYMENT / SETUP / TESTING
  updated to match.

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
