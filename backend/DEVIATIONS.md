# Backend Deviations from API_CONTRACT.md

These are intentional, documented deviations. None break the contract's
observable JSON shape unless noted.

1. **Lazy deadline/overdue scan.** Notifications of type `deadline`/`overdue`
   are generated on demand when `GET /api/notifications` is called (spec §3.7),
   not by a background scheduler (no scheduler in the single-process dev
   setup). The scan is idempotent and commits before the response.

2. **Email validation.** Contract uses `EmailStr`; we use a custom regex
   validator so reserved TLDs (`.test`, `.local`) used by the e2e scenario are
   accepted. `email-validator>=2.x` rejects those by policy.

3. **Host DB/Redis ports.** docker-compose maps Postgres host 5433→5432 and
   Redis host 6380→6379 to avoid colliding with an unrelated project already
   using 5432/6379 on the host. Container-internal ports are standard.

4. **Refresh-token revocation store.** Uses Redis when `REDIS_URL` is set,
   otherwise an in-process set. In multi-worker production all workers must
   share Redis; documented in deployment docs.
