# Setup guide

## Requirements

- Docker + Docker Compose v2+ (any recent engine)
- For local dev instead of containers: Python 3.13+, Node 20+ (22+ recommended), `uv` (optional, for the scenario script)

## 1 · Configure environment

```bash
cp .env.example .env
# set POSTGRES_PASSWORD and SECRET_KEY (long random string) — both are
# mandatory: docker compose refuses to start without them.
```

| Variable | Used by | Meaning |
|---|---|---|
| `POSTGRES_USER/PASSWORD/DB` | compose · backend | database credentials (`PASSWORD` mandatory) |
| `SECRET_KEY` | backend | JWT signing — **must** be set |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | backend | access-token lifetime (default 30) |
| `DEBUG` | backend | `true` exposes email/verification tokens in responses and console |
| `CORS_ORIGINS` | backend | comma-separated browser origins |
| `NEXT_PUBLIC_API_URL` | frontend (build-time) | API base the browser calls |
| `NEXT_PUBLIC_WS_URL` | frontend (build-time) | WebSocket endpoint |
| `DEV_DATABASE_URL` / `DEV_REDIS_URL` | host-side dev only | host-mapped ports 5433/6380 |
| `SMTP_HOST`/`PORT`/`USER`/`PASSWORD`/`FROM`/`TLS` | backend | optional outbound mail — empty `SMTP_HOST` logs mail to the backend console instead; see [EMAIL.md](EMAIL.md) |

`NEXT_PUBLIC_*` are inlined when the frontend image builds — change them, then
rebuild: `docker compose build frontend`.

## 2 · Run everything

```bash
docker compose up --build
# frontend http://localhost:3000 · API http://localhost:8000/api · Swagger /docs
```

Host port notes: Postgres is published on **5433** and Redis on **6380**
because another local project owns 5432/6379. Inside the compose network the
standard ports apply. Both are additionally bound to **127.0.0.1 only** —
they are never reachable from the network. Frontend (:3000) and API (:8000)
are reachable from any device on the LAN or your tailnet:
`tailscale ip -4` → `http://<tailscale-ip>:3000` (or the MagicDNS name,
`http://<machine>:3000`). See *Network exposure* in
[DEPLOYMENT.md](DEPLOYMENT.md).

## 3 · Local dev loop (app outside containers)

```bash
docker compose up -d postgres redis
cd backend
python -m venv .venv && .venv/bin/pip install -r requirements.txt -r requirements-dev.txt
cp ../.env .env   # then point DATABASE_URL at localhost:5433, REDIS_URL at localhost:6380
.venv/bin/alembic upgrade head
.venv/bin/uvicorn app.main:app --reload --port 8000
```

```bash
cd frontend && npm install && npm run dev
```

Reset the dev database (destructive):

```bash
cd backend && .venv/bin/python -c "import psycopg; c=psycopg.connect('postgresql://taskflow:<pw>@localhost:5433/taskflow'); c.autocommit=True; c.execute('DROP SCHEMA public CASCADE; CREATE SCHEMA public; GRANT ALL ON SCHEMA public TO taskflow;')"
.venv/bin/alembic upgrade head
```

## 4 · First-run smoke

1. Open <http://localhost:3000/register>, create an account.
2. With `DEBUG=true`, copy `debug_verification_token` from the register
   response → `http://localhost:8000/api/auth/verify-email?token=…` (or use
   the profile page). Without `DEBUG=true` set `SMTP_*` (see `.env.example`)
   so the verification mail is actually delivered; with neither, mail is
   logged to the backend console.
3. Create a project, add a task, open the board — drag a card; a second
   browser window updates live.
