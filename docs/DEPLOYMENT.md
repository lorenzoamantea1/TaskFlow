# Deployment guide

The compose stack in this repo is a *production-shaped* setup: the same images
and wiring work behind a TLS proxy. Adjust the noted items for a public host.

## Images

- `infrastructure/docker/backend.Dockerfile` — python:3.12-slim, deps from
  `requirements.txt`, non-root `appuser`, runtime-only file set (no tests /
  dev requirements / local env files), `HEALTHCHECK` probing `/api/health`,
  entrypoint runs `alembic upgrade head` then
  `uvicorn app.main:app --host 0.0.0.0 --port 8000 --no-access-log` (the WS
  endpoint carries its access token in the query string; the access log would
  write it to disk — request logging is handled by RequestLogMiddleware,
  which never logs query strings).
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
   unauthenticated caller, i.e. anyone could reset any account.
2. **Secrets**: strong unique `SECRET_KEY` and DB password; provide via the
   deploy platform, not a committed `.env`. Compose fails fast when either is
   missing. No `.env*` file is ever copied into an image (`.dockerignore`).
3. **CORS + URLs**: set `CORS_ORIGINS=https://app.example.com`,
   `NEXT_PUBLIC_API_URL=https://api.example.com`,
   `NEXT_PUBLIC_WS_URL=wss://api.example.com/ws`, then rebuild the frontend.
4. **TLS termination**: terminate HTTPS/WSS at a proxy (Caddy/nginx/Traefik).
   The proxy must forward `Upgrade`/`Connection: upgrade` headers for `/ws`.
   The image already runs uvicorn with `--proxy-headers`; set
   `TRUSTED_PROXY_CIDRS` to your proxy's IPs/CIDRs so the rate limiter and
   audit logs see real client IPs instead of the proxy (left unset, only
   loopback peers are trusted and X-Forwarded-For is ignored).
5. **Redis**: keep `REDIS_URL` set. Refresh-token revocation and rate
   limiting fall back to per-process memory without it — correct only for a
   single worker. With multiple backend workers Redis is mandatory.
6. **Media**: `MEDIA_DIR` (default `/data/uploads`) must live on a persistent
   volume or object storage; the compose `uploads` volume covers single-host.
   Attachments are streamed through the API (RBAC-gated), not served static.
7. **Migrations**: the backend entrypoint auto-runs `alembic upgrade head` at
   start. For zero-downtime roll-outs run `alembic upgrade head` as a release
   step and set `command: sleep infinity`-style warm containers, or simply
   accept brief cold starts on small teams.
8. **Workers**: `uvicorn --workers N` (behind the same image) is fine once
   Redis is configured; the WS outbox is per-process — a socket only receives
   events published by its own process unless you add a Redis pub/sub relay.
   Keep one WS worker (or add sticky routing + the relay) for guaranteed
   fan-out.
9. **Backups**: `pg_dump` on a schedule; snapshot the `uploads` volume.
10. **Health**: `GET /api/health` → `{"ok":true}` and probes the database
   (`SELECT 1`; 503 when Postgres is unreachable, so orchestrators stop
   routing traffic before the API 500s). Redis is deliberately not probed —
   the app degrades gracefully without it. Both images carry Docker
   `HEALTHCHECK`s and compose starts the frontend only once the backend is
   healthy.
11. **Logs**: every compose service uses json-file rotation (10 MB × 3).
    Uvicorn's access log is disabled (WS tokens in query strings); HTTP
    requests are logged by RequestLogMiddleware (method, path, status,
    duration — no query strings) and rate-limited (429) responses included.

## Email delivery

Verification and password-reset mail go through `SMTP_*` settings (passed
through by compose: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`,
`SMTP_FROM`, `SMTP_TLS`; see `.env.example`). With `SMTP_HOST` empty the mail
is logged to the backend container stdout instead of being sent — fine for
local runs, **not** a recovery path for real users (they can never read the
logs). Only STARTTLS on 587 is implemented; there is no implicit-TLS/465
client. On a public host without SMTP, password reset is effectively disabled
for real users (only `DEBUG=true` exposes tokens, and that must stay off).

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
  `100.64.0.0/10`, `*.ts.net`, single-label MagicDNS names, any port).
  Unmatched origins get no `Access-Control-Allow-Origin`; the token flows are
  Bearer-based (no cookies), so relaxed origin matching carries no CSRF risk.
- Optional HTTPS on the tailnet: `tailscale serve` terminates TLS on the
  machine's `*.ts.net` name; with it, the runtime fallback automatically uses
  `https`/`wss`. Otherwise tailnet WireGuard already encrypts transport —
  plain `http://<tailscale-ip>:3000` is fine inside the tailnet.

## Scaling notes

- Analytics endpoints compute aggregates in Python over scoped project sets —
  fine at team scale (hundreds of projects); add SQL roll-ups first if that
  ever heats up.
- Deadline/overdue notifications are materialized by an in-process
  APScheduler sweep (hourly) plus an idempotent lazy scan on list (see
  DEVIATIONS.md item 1); no external cron is needed or useful.

## Roll-back

Images are immutable tags per build; roll back by redeploying the previous tag.
Migrations are forward-only; keep a `pg_dump` before applying releases that
alter schema.
