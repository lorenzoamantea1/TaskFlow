# Backend Deviations from API_CONTRACT.md

These are intentional, documented deviations. None break the contract's
observable JSON shape unless noted.

1. **Deadline/overdue notifications are scheduled; the list endpoint is read-only.**
   An in-process APScheduler interval job (hourly, `notification_scheduler.py`,
   wired into the app lifespan) sweeps **every** user's eligible tasks and
   materializes `deadline`/`overdue` notifications idempotently: a unique
   index on `(user_id, type, link)` (migration `3d8b2f9a1c64`) plus
   dialect-aware `INSERT … ON CONFLICT DO NOTHING`, so concurrent scans
   cannot multiply rows. `GET /api/notifications` is deliberately
   **read-only** (backend audit M9): freshness comes from the sweep, so
   polling never writes and the GET stays safely cacheable and retriable.
   The scan is scoped to **non-archived** projects, and
   deduplication also considers soft-dismissed notifications (see item 9),
   so a notification the user deleted never reappears. With multiple backend
   workers every process sweeps; the unique index keeps the outcome
   idempotent (only redundant queries).

2. **Email validation.** Contract uses `EmailStr`; we use a custom regex
   validator so reserved TLDs (`.test`, `.local`) used by the e2e scenario are
   accepted. `email-validator>=2.x` rejects those by policy (the package is
   not a dependency).

3. **Host DB/Redis ports.** docker-compose maps Postgres host 5433→5432 and
   Redis host 6380→6379 to avoid colliding with an unrelated project already
   using 5432/6379 on the host. Container-internal ports are standard.

4. **Refresh-token revocation store.** Uses Redis when `REDIS_URL` is set,
   otherwise an in-process set. In multi-worker production all workers must
   share Redis; documented in deployment docs. Rotation consumes the old
   token with an atomic Redis `SET NX` (or the in-process set), so two
   concurrent replays of a stolen token cannot both succeed; Redis errors
   fail closed (the refresh is rejected) instead of silently falling back to
   memory. Additionally, refresh tokens carry the user's `token_epoch`:
   bumping it (password reset or logout) revokes every outstanding refresh
   token at once.

5. **Project/team deletion is owner-only server-side.** Enforced with the
   `owner` rung of the role ladder, matching the spec and the frontend RBAC
   helpers (admins manage members/settings but cannot delete).

6. **Archive is a status, not a flag.** Projects toggle `status='archived'`;
   `GET /api/projects` **excludes archived projects by default** — they are
   only returned when `?status=archived` (or another explicit status) is
   passed, so archiving actually removes a project from day-to-day views.
   Tasks of archived projects remain reachable by explicit `project_id`
   queries so history/audit stay available to members. The dedicated archive
   endpoint accepts `admin+` (same rung as `PUT /projects/{id}`); since
   audit-3 F4 / audit-4 B-P2-3, `PUT` refuses **any** transition involving
   `archived` (422) — the archive endpoint is the only path, because it is
   the one that records `previous_status` and writes the audit row. It is
   idempotent: re-archiving or un-archiving an already-in-state project is a
   no-op. The contract's RBAC summary lists archive under `owner`; this is
   deliberately more permissive because archiving is reversible.

7. **Default task status on create is `todo`.** `POST /tasks` without an
   explicit `status` lands in `todo`; board column "+" always sends the
   column's status.

8. **Team analytics are scoped by project visibility.** `GET
   /analytics/team` rolls up every member of projects the caller can access
   (which includes team-linked projects), rather than requiring a `team_id`
   parameter. All analytics endpoints exclude archived projects from their
   aggregations.

9. **Dismissed deadline/overdue notifications stay dismissed.** Deleting a
   `deadline`/`overdue` notification soft-dismisses it (hidden from listings
   and from the scan's dedup) instead of hard-deleting, so a later scan
   cannot resurrect it. Other notification types are hard-deleted as before.
   Dismissed rows older than `DISMISSED_RETENTION_DAYS` (30) are purged by
   the retention job (item 23) — except `deadline`/`overdue` rows whose task
   still exists, is not completed, and sits in a non-archived project: those
   are the scan's dedup key, and purging them would resurrect the
   notification on the next sweep (audit-4 B-P3-1).

10. **`DEBUG=true` verification token in the register response.** Register
    returns `debug_verification_token` when `DEBUG=true`, mirroring the
    contract's `debug_token` on forgot-password. Verification/reset tokens
    are stored hashed, so the raw token cannot be recovered later; the
    response field is the only way to complete verification without SMTP.

11. **Password length is capped at 72 UTF-8 bytes.** The contract requires
    ≥ 8 characters and sets no upper bound; bcrypt only considers the first
    72 bytes (and raises beyond that), so longer passwords are rejected with
    a clean 422 at register/reset time.

12. **Global activity feed includes project-less audit rows.** Team events
    (`team.*`, team `member.*`) are logged without a project reference and
    are shown in `GET /api/activity` to members of the referenced team; rows
    with neither project nor team reference (e.g. `project.deleted`, which
    must survive the FK cascade) are shown to their actor. Project-scoped
    feeds (`?project_id=`) are unchanged.

13. **WebSocket scope is refreshed, not frozen.** A live socket re-resolves
    its accessible project set and re-checks token expiry at least every 30
    seconds (and on every received frame), and is closed with code 4401 when
    its access token expires. Membership changes therefore propagate to open
    sockets within that window rather than requiring a reconnect.


14. **Logout and password reset revoke access tokens globally per user.**
    Stateless JWTs carry the user's `token_epoch` at issuance and
    `get_current_user` rejects tokens minted before the current epoch, so a
    logout (or reset) kills outstanding access tokens immediately instead of
    leaving a 30-minute window. Trade-off: the epoch
    is per user, so signing out on one device signs out every device; a
    per-device not-before would need a session store this app does not have.

15. **CORS runs without `allow_credentials`.** Auth is Bearer-header only —
    no cookies — so cross-origin requests never carry credentials; keeping
    the flag off removes the credentialed-CORS attack surface entirely. The default origin regex is unchanged.

16. **The WS access token rides in the query string.** `GET /ws?token=…` is
    kept because browsers cannot set headers on WebSocket handshakes; app
    logs scrub `token=…` and the HTTP request logger never records WS query
    strings. Intermediate TLS proxies can still see it; first-message auth
    was considered and left out of scope (the socket authenticates at
    connect time and expiry closes it with code 4401).

17. **Enumeration surface is narrowed where anonymous callers can reach it.**
    `POST /api/auth/register` returns one unified 409 for email/username
    collisions. Member-add errors keep per-reason messages: only project/team
    admins can call them and the member roster is already visible to them, so
    no anonymous signal leaks (assessed per endpoint).

18. **Kanban move positions are server-recomputed, not client-persisted.**
    The spec's Kanban rule has the client compute the midpoint float and the
    server persist it verbatim. Repeated midpoint insertion under concurrency
    collapses floats toward equality and races (`1000 * count` create
    positions collide), so the server treats the
    client float as a slot hint only: under a per-`(project, status)`
    transaction-scoped advisory lock it recomputes the position between the
    destination column's real neighbours and renormalizes the column when the
    smallest gap drops below 1e-6. The wire shape is unchanged (the response
    carries a float `position`), ordering matches the drop intent, but the
    persisted value can differ from the hint. The lock is PostgreSQL-only
    (a silent no-op on SQLite, the test dialect); true-concurrency proofs ran
    against live Postgres. `API_CONTRACT.md` §Kanban ordering rule was
    updated to match.

19. **"Member invitations" add existing users only — no pending-invitation
    flow.** The spec's §3.6 ("Member invitations", "Project invitations") can
    be read as inviting people who do not have accounts yet. TaskFlow adds
    **existing** users by email: `project_service.add_member` /
    `team_service` return 404 for an email with no account, and the caller
    sends an `invitation` notification once the person is a member. A real
    pending-invitation flow (single-use hashed token emailed to the invitee,
    accepted at registration) was assessed and deliberately left out of scope:
    it needs outbound email plumbing beyond the
    existing SMTP passthrough, token expiry/revocation UX, and registration
    flows that accept an invite token. The limitation is documented in
    README §Key behaviours and API_CONTRACT §projects/§teams instead.
    Known tradeoff (audit-7 F3): the resulting error messages
    ("No account for: …" / 404) disclose whether an email has an account —
    an account-existence oracle. It is kept deliberately because a generic
    message would make the existing-users-only flow unusable (the caller
    cannot tell the operator which address failed); the auth rate limit
    (10 req/min/IP) throttles bulk probing.

20. **Archived projects are read-only (Batch 6).** DEVIATIONS #6 keeps
    archived-project content *readable* for history/audit; Batch 6 closes the
    other half of the intent: every write to an archived project's tasks
    (create/update/status/assign/move/delete), comments (create/edit/delete)
    and attachments (upload/delete) fails with **409** ("This project is
    archived — unarchive it to make changes.") until the project is
    unarchived. The check runs after RBAC so non-members still get 403 (no
    archived-state leak). The contract's RBAC summary is silent on archive
    writes; this is the deliberate product decision.

21. **Logout kills access tokens even with a stale refresh token (Batch 6).**
    Item 14's epoch bump used to be skipped when the supplied refresh token
    was invalid/expired/already-revoked (early return), which left access
    tokens alive for up to their 30-minute TTL. The caller is already
    authenticated, so the epoch now bumps unconditionally and every outstanding
    session dies; a *valid foreign* refresh token still 403s. Response shape
    unchanged (`{"ok": true}`).

22. **Subtasks are a REST-only resource (Batch 6).** Checklist items live
    under `/api/tasks/{id}/subtasks` (list/create/patch/delete, `member`+ to
    write) and emit **no** WebSocket events — the task detail page owns the
    surface and refetches on mutation. The task object is unchanged (no
    rollup fields) to keep every existing payload byte-identical. Positions
    use the same float-gap style as tasks (max + 1000). `POST
    /api/tasks/{id}/duplicate` copies the task fields but never
    comments/attachments/subtasks, and drops the assignee when that user is no
    longer a project member.

23. **Retention cleanup for write-only tables.** Consumed/expired tokens,
    dismissed notifications older than 30 days and activity logs older than
    180 days are purged by a daily APScheduler job (`run_cleanup_job`,
    03:23 local, `notification_scheduler.py`). The contract guarantees
    nothing about their lifetimes, and no listing ever shows purged rows, so
    the purge is invisible except for the history window it bounds.
    Dismissed `deadline`/`overdue` rows are exempt while their task can still
    regenerate them (item 9, audit-4 B-P3-1).

24. **WebSocket sockets are capped per user.** The rate-limit middleware only
    covers HTTP scopes, so WS handshakes were unlimited (audit-4 B-P3-4): a
    single valid token could open unbounded sockets. `ConnectionManager` now
    enforces `MAX_SOCKETS_PER_USER = 5`; over-cap handshakes are accepted
    (so the code is delivered) and closed with **4429** (Too Many Requests,
    same framing as the 4401 auth close).

25. **Attachment files die with their parent.** Deleting a task or project
    cascades the `attachments` rows away, and since audit-4 B-P2-2 the file
    paths are collected **before** the delete and unlinked after the commit
    commits — previously the rows cascaded but the bytes on disk were
    orphaned forever (and the per-user quota, a SUM over live rows, silently
    under-counted them). Unlink failures are logged, never fatal.

26. **Status changes re-append at the destination column.** `PUT
    /tasks/{id}` and `PATCH /tasks/{id}/status` used to keep the task's old
    column position when the status changed, so board order after a dropdown
    change was arbitrary (or colliding, leaving order to the id tiebreak).
    Since audit-4 B-P3-3 both paths take the `(project, status)` advisory
    lock and append at `max(position) + gap`, exactly like `/move` and
    create.
