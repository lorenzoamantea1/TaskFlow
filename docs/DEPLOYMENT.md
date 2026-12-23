# Deployment guide

The compose stack in this repo is a *production-shaped* setup: the same images
and wiring work behind a TLS proxy. Adjust the noted items for a public host.

## Images

- `infrastructure/docker/backend.Dockerfile` — python:3.13-slim, deps from
  `requirements.txt`, non-root `appuser`, runtime-only file set (no tests /
  dev requirements / local env files), `HEALTHCHECK` probing `/api/health`,
  entrypoint runs `alembic upgrade head` then
  `uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1 --no-access-log
  --proxy-headers`
  (the WS endpoint carries its access token in the query string; the access
  log would write it to disk — request logging is handled by
  RequestLogMiddleware, which never logs query strings; `--workers 1` is a
  deliberate pin — see checklist item 8).
- `infrastructure/docker/frontend.Dockerfile` — node:22-alpine multi-stage;
  `next build` with `output: "standalone"`; runner copies
  `.next/standalone` + static + public, runs as non-root with a `HEALTHCHECK`
  on `/`, `node server.js` on 3000. **`NEXT_PUBLIC_API_URL`/`NEXT_PUBLIC_WS_URL`
  are baked at build time** — pass them as `build.args` for your public origin;
  left empty, the bundle derives the backend origin from the browser hostname
  at runtime.

## Checklist for a public deployment

1. **`DEBUG=false`**: never run a public deployment with `DEBUG=true` — it
   makes `POST /api/auth/forgot-password` return the reset token to any
   unauthenticated caller, i.e. anyone could reset any account. With
   `DEBUG=false` the interactive API docs join the gate: `/docs` and
   `/openapi.json` answer anonymous callers with 401 (bearer header or
   `?token=`).
2. **Secrets**: strong unique `SECRET_KEY`, DB password and `ADMIN_PASSWORD`
   (the seeded administration account, created on first boot); provide via
   the deploy platform, not a committed `.env`. Compose fails fast when
   `SECRET_KEY` or the DB password is missing. No `.env*` file is ever
   copied into an image (`.dockerignore`).
3. **CORS + URLs**: set `CORS_ORIGINS=https://app.example.com`,
   `NEXT_PUBLIC_API_URL=https://api.example.com`,
   `NEXT_PUBLIC_WS_URL=wss://api.example.com/ws`, then rebuild the frontend.
   The same two values also tighten the frontend CSP's `connect-src` at
   build time; left empty, the header falls back to scheme wildcards (a
   runtime-derived origin cannot be expressed statically). The refresh
   cookie is `SameSite=Lax`, so app and API must share a registrable
   domain; on split domains serve both over TLS and switch the cookie to
   `SameSite=None; Secure`.
4. **TLS termination**: terminate HTTPS/WSS at a proxy (Caddy/nginx/Traefik).
   The proxy must forward `Upgrade`/`Connection: upgrade` headers for `/ws`.
   The image already runs uvicorn with `--proxy-headers`; set
   `TRUSTED_PROXY_CIDRS` to your proxy's IPs/CIDRs so the rate limiter and
   audit logs see real client IPs instead of the proxy (left unset, only
   loopback peers are trusted and X-Forwarded-For is ignored).
5. **Redis**: keep `REDIS_URL` set. Refresh-token revocation and rate
   limiting fall back to per-process memory without it — correct only for a
   single worker (which is the only supported mode anyway, item 8). The
   compose Redis runs with `--appendonly yes` (fsync every second), so
   revocation state survives restarts and crashes with a loss window of at
   most ~1 s; the old RDB-only setup could resurrect revoked refresh tokens
   for up to a full snapshot interval after a crash. RDB snapshots
   (`--save 60 1`) are kept alongside as a periodic checkpoint.
6. **Media**: `MEDIA_DIR` (default `/data/uploads`) must live on a persistent
   volume or object storage; the compose `uploads` volume covers single-host.
   Attachments are streamed through the API (RBAC-gated), not served static.
7. **Migrations**: the backend entrypoint auto-runs `alembic upgrade head` at
   start. For zero-downtime roll-outs run `alembic upgrade head` as a release
   step and set `command: sleep infinity`-style warm containers, or simply
   accept brief cold starts on small teams.
8. **Workers — run ONE, always.** ⚠️ WebSocket fan-out is **per-process**:
   `ws_manager` keeps its socket dict in process memory and the outbox
   dispatches only within one process. Running `uvicorn --workers N` (N > 1)
   **BREAKS realtime updates** — a socket connected to worker A silently never
   receives events produced by worker B; there is no error, no log, just
   stale boards. The backend image therefore pins `--workers 1` explicitly in
   its entrypoint; do not override it. Multi-worker is only possible after
   adding a Redis pub/sub relay for the outbox (not implemented). Redis is still mandatory even for one worker: it
   holds refresh-token revocation and rate-limit state.
9. **Backups**: run `scripts/backup.sh` on a schedule (see
   [Backups & restore](#backups--restore) below); `./deploy.sh --backup`
   takes a backup before every deploy.
10. **Health**: `GET /api/health` → `{"ok":true}` and probes the database
   (`SELECT 1`; 503 when Postgres is unreachable, so orchestrators stop
   routing traffic before the API 500s). Redis is deliberately not probed —
   the app degrades gracefully without it: the rate limiter falls back to
   in-memory fixed-window buckets (audit-7 F8 — with the deliberate
   `--workers 1` pin the limit is still enforced, just per-process rather
   than shared; outbox fan-out and notification dedup are likewise
   best-effort without Redis). Both images carry Docker
   `HEALTHCHECK`s and compose starts the frontend only once the backend is
   healthy.
11. **Logs**: every compose service uses json-file rotation (10 MB × 3).
    Uvicorn's access log is disabled (WS tokens in query strings); HTTP
    requests are logged by RequestLogMiddleware (method, path, status,
    duration — no query strings) and rate-limited (429) responses included.
    The app also scrubs `token=` from any log record (install_log_scrubbing).
    **Any external proxy in front of the stack must likewise avoid logging
    query strings** — the WS access token rides in `?token=` (audit-7 F5);
    with `--proxy-headers` + `TRUSTED_PROXY_CIDRS` set, the proxy's own
    access log is the remaining place a token could leak.

## Compose hardening & supply chain

The compose stack applies a hardening baseline to every service
(`docker-compose.yml`):

- **Resource limits** (`deploy.resources.limits`, honoured by Docker Compose
  v2+ outside swarm): postgres 1 cpu / 1 G, backend 1 cpu / 1 G, frontend
  1 cpu / 512 M, redis 0.5 cpu / 256 M — sized for a small team app.
- **`no-new-privileges`** on every service; `cap_drop: ALL` everywhere, with
  only the entrypoint hand-off caps added back for postgres/redis (they
  start as root to chown their data dirs and drop to the service user).
- **Read-only root filesystems** with tmpfs scratch where needed: postgres
  (`/tmp`, `/run/postgresql` socket dir), backend (`/tmp` — Starlette spools
  multipart uploads > 1 MiB to disk before streaming them into the uploads
  volume), frontend (`/tmp`). All data writes go to named volumes.
- **Digest-pinned registry images**: `postgres:16-alpine` and `redis:7-alpine`
  are pinned by `sha256` digest with the friendly tag kept as a comment.
  `.github/dependabot.yml` refreshes the pins weekly (docker, npm, pip,
  github-actions; minor/patch grouped into one PR per ecosystem).

## Email delivery

Verification and password-reset mail go through `SMTP_*` settings (passed
through by compose: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`,
`SMTP_FROM`, `SMTP_TLS`; see `.env.example`). With `SMTP_HOST` empty the mail
is logged to the backend container stdout instead of being sent — fine for
local runs, **not** a recovery path for real users (they can never read the
logs). Only STARTTLS on 587 is implemented; there is no implicit-TLS/465
client. On a public host without SMTP, password reset is effectively disabled
for real users (only `DEBUG=true` exposes tokens, and that must stay off).
Email links follow the browser's `Origin` header (the page URL the user is
on); set `APP_URL` to the public frontend origin as the fallback for
non-browser callers (MCP, scripts).

Full settings reference, the email design (logo/CTA/date footer), relay
examples (Mailgun/Gmail/etc.), TLS-certificate gotchas and a troubleshooting
checklist: [docs/EMAIL.md](EMAIL.md).

## Network exposure (0.0.0.0 + Tailscale)

- `3000` (frontend) and `8000` (API/WS) are published on `0.0.0.0` — reachable
  from the LAN and from any tailnet device at the machine's Tailscale IPv4
  (`tailscale ip -4`, e.g. `100.65.x.x`) or MagicDNS short name
  (`http://<machine>:3000`).
- `5433` (Postgres) and `6380` (Redis) are bound to `127.0.0.1` only — host
  tools and the alembic/dev workflow keep working, nothing else can reach them.
- The frontend resolves the backend origin **at runtime** from
  `window.location.hostname` (port 8000, ws/wss follows the page protocol),
  so a single image serves localhost, LAN IPs, Tailscale IPs and ts.net names
  alike. Baking `NEXT_PUBLIC_API_URL/WS_URL` at build time still overrides it.
- CORS: `CORS_ORIGINS` exact list + `CORS_ORIGIN_REGEX` (default: loopback,
  **any IPv4 host** — LAN, tailnet CGNAT, public IPs — `*.ts.net`,
  single-label MagicDNS names; any port). Unmatched origins get no
  `Access-Control-Allow-Origin` and their preflight fails with 400; the token
  flows are Bearer-based (no cookies), so relaxed origin matching carries no
  CSRF risk. Lock down with `CORS_ORIGIN_REGEX=^$` plus an exact
  `CORS_ORIGINS` list for domain-based public hosts.
- Optional HTTPS on the tailnet: `tailscale serve` terminates TLS on the
  machine's `*.ts.net` name; with it, the runtime fallback automatically uses
  `https`/`wss`. Otherwise tailnet WireGuard already encrypts transport —
  plain `http://<tailscale-ip>:3000` is fine inside the tailnet.

## Backups & restore

`scripts/backup.sh` produces two artifacts per run into a configurable
directory (default `./backups`, override with `--out DIR` or `$BACKUP_DIR`):

1. `taskflow-<timestamp>.dump` — `pg_dump -Fc` of the compose `postgres`
   service, run via `docker compose exec` (loopback-safe: no DB port needs
   to be reachable; the dump is verified with `pg_restore --list` before
   the run is considered complete), and
2. `taskflow-<timestamp>-uploads.tar.gz` — tar of the `uploads` volume
   contents (attachments), taken from inside the backend container.

Retention/rotation: only the newest **`--keep N`** generations (default 7,
or `$KEEP`) are kept; older dump+tar pairs are deleted automatically, so the
script is safe to run unattended from cron.

`scripts/restore.sh <dump> [--uploads <tar>] [--yes]` restores a dump with
`pg_restore --clean --if-exists` (**destructive** — it replaces the current
database) and optionally extracts the uploads tar over `/data/uploads`. It
refuses to run without an explicit dump path and, without `--yes`, requires
an interactive confirmation (it will not proceed from a non-TTY stdin, so a
mis-scheduled cron job cannot silently wipe data).

### Scheduling — cron

```cron
# /etc/cron.d/taskflow-backup  (adjust path; run as a user in the docker group)
MAILTO=ops@example.com
30 2 * * *  deploy  cd /opt/TaskFlow && BACKUP_DIR=/var/backups/taskflow ./scripts/backup.sh >> /var/log/taskflow-backup.log 2>&1
```

Point `BACKUP_DIR` at a disk **separate from the Docker host's data disk**
(or rsync/copy the artifacts off-box afterwards) — a backup on the same
failing disk is not a backup.

### Scheduling — systemd timer

`/etc/systemd/system/taskflow-backup.service`:

```ini
[Unit]
Description=TaskFlow backup (pg_dump + uploads tar)

[Service]
Type=oneshot
WorkingDirectory=/opt/TaskFlow
Environment=BACKUP_DIR=/var/backups/taskflow
ExecStart=/opt/TaskFlow/scripts/backup.sh
```

`/etc/systemd/system/taskflow-backup.timer`:

```ini
[Unit]
Description=Nightly TaskFlow backup

[Timer]
OnCalendar=*-*-* 02:30:00
Persistent=true

[Install]
WantedBy=timers.target
```

Then `systemctl daemon-reload && systemctl enable --now taskflow-backup.timer`.
`Persistent=true` catches up a missed run after downtime.

### Retention guidance

- **Default 7 generations** suits a daily job (one week of history). For a
  nightly cron keep 7–14; for hourly runs (higher change rate) keep 24–48.
- Keep at least one generation **older than your longest realistic outage**
  and consider a weekly/monthly copy kept for 30+ days (rotation only prunes
  within `BACKUP_DIR`; copy the artifact you want to keep long-term
  elsewhere before it ages out).
- `./deploy.sh --backup` snapshots before every deploy — cheap insurance
  against a bad release.

### Restore drills

A backup you have never restored is a rumor. **Drill the restore
quarterly.** Never drill against the live database — restore into a scratch
database on the same Postgres container (loopback-safe, no extra stack):

```bash
DUMP=/var/backups/taskflow/taskflow-<timestamp>.dump
docker compose exec postgres createdb -U taskflow taskflow_drill
docker compose exec -T postgres pg_restore -U taskflow -d taskflow_drill \
    --no-owner < "$DUMP"
# sanity-check the scratch DB, then clean up:
docker compose exec postgres psql -U taskflow -d taskflow_drill -c '\dt'
docker compose exec postgres dropdb  -U taskflow taskflow_drill
```

Also verify the uploads tar (`tar -tf <tar> | head`) and, on a staging host
if you have one, a full `scripts/restore.sh <dump> --uploads <tar> --yes`
followed by `curl -s http://localhost:8000/api/health` and a spot-check of
known rows/attachments. Record the date and duration of each drill; if a
drill fails, the backup strategy is not done.

## Scaling notes

- **Do not scale backend workers.** WS fan-out is per-process, so
  `--workers > 1` silently drops realtime updates without a relay (the image
  pins `--workers 1`; see checklist item 8). Scale by adding replicas of the
  whole stack only after implementing a Redis pub/sub relay.
- Analytics endpoints compute aggregates in Python over scoped project sets —
  fine at team scale (hundreds of projects); add SQL roll-ups first if that
  ever heats up.
- Deadline/overdue notifications are materialized by an in-process
  APScheduler sweep (hourly); the list endpoint is read-only (see
  DEVIATIONS.md item 1); no external cron is needed or useful.

## Roll-back

`deploy.sh` builds the compose images untagged (`:latest` for this compose
project), so there is no image-tag rollback path: to roll back, check out the
previous commit and redeploy (`./deploy.sh --build`), or run two compose
projects side by side if you need instant revert. Keep a backup
(`scripts/backup.sh`, or `./deploy.sh --backup` which does it automatically
before every deploy) before applying releases that alter schema, and restore
with `scripts/restore.sh` if a release has to be walked back (see
[Backups & restore](#backups--restore)). After a deploy, `./deploy.sh`
always smoke-checks `/api/health`; add `--smoke` to also run the full
end-to-end scenario against the deployed stack.
