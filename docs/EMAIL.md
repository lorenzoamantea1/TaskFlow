# Email & SMTP configuration

Verification and password-reset mail is the only outbound email in TaskFlow.
It is sent by [`backend/app/services/email_service.py`](../backend/app/services/email_service.py)
as a **branded HTML email** (logo, layout, date footer — see
[Email design](#email-design)) with a plain-text alternative, through any
standard SMTP relay — or, when unconfigured, logged to the backend console
instead. Everything is driven by the `APP_URL` / `SMTP_*` settings in
[`.env.example`](../.env.example); compose passes them through with
`${VAR:-default}` expansion (see [`docker-compose.yml`](../docker-compose.yml)).

## What gets sent

| Flow | Trigger | Subject | Links to |
|---|---|---|---|
| Email verification | `POST /api/auth/register`, `POST /api/auth/resend-verification` (profile page) | `Verify your TaskFlow email` | `{origin}/verify-email?token=<raw>` |
| Password reset | `POST /api/auth/forgot-password` | `Reset your TaskFlow password` | `{origin}/reset-password?token=<raw>` |

Both flows always send **`multipart/alternative`**: a `text/plain` part (the
same links and token, for old clients and for the console log) and a
`text/html` part (the designed card). The frontend pages
`/verify-email` and `/reset-password` read the token from `?token=` — the
verification page confirms in one click, the reset page pre-fills the token.

Notes that matter in practice:

- **Links are absolute and follow the current URL**: browser-triggered mail
  (register, forgot-password, resend) builds its links from the request's
  `Origin` header — the page URL the user is on right now (localhost, LAN IP,
  tailnet name, public host) — so a link clicked from the tailnet points back
  at the tailnet. `APP_URL` is the fallback for callers without an `Origin`
  header (MCP server, scripts, tests).
- **Tokens are single-use and stored hashed**; the raw token exists only in
  the email. Expiry is `EMAIL_TOKEN_EXPIRE_HOURS` (default **24 h**), also
  stated in the mail itself. A password reset burns every outstanding
  reset/verification token for that user and revokes all sessions
  (token-epoch bump).
- **Delivery is best-effort**: there is no queue, no retry, no bounce
  handling. A failed send is logged and the request still succeeds — the
  user re-triggers the flow (resend from the profile page, or request a new
  reset link).

## Settings reference

| Variable | Default | Meaning |
|---|---|---|
| `APP_URL` | `http://localhost:3000` | **Fallback** link origin for callers that send no `Origin` header (MCP, CLI, scripts). Browser-triggered mail uses the page origin instead — see below. |
| `SMTP_HOST` | *(empty)* | Relay hostname. **Empty = console mode**: mail is logged to the backend container stdout instead of being sent. |
| `SMTP_PORT` | `587` | Relay port. Only STARTTLS-on-587 is implemented — there is **no implicit-TLS/465 client**. |
| `SMTP_USER` | *(empty)* | LOGIN username. Empty skips `LOGIN` entirely (unauthenticated relays). |
| `SMTP_PASSWORD` | *(empty)* | LOGIN password (only used when `SMTP_USER` is set). |
| `SMTP_FROM` | `TaskFlow <no-reply@taskflow.local>` | `From` header. Should be a domain your relay accepts, or the relay rewrites/rejects it. |
| `SMTP_TLS` | `true` | `true` = `STARTTLS` after connect. `false` = plaintext connection (and plaintext `LOGIN` when credentials are set). |

Related backend setting: `EMAIL_TOKEN_EXPIRE_HOURS` (default `24`) — token
lifetime, independent of SMTP.

Example (generic SMTP relay — Mailgun, SendGrid, Postmark, Amazon SES and
most hosts offer one):

```bash
APP_URL=https://app.example.com
SMTP_HOST=smtp.mailgun.org
SMTP_PORT=587
SMTP_USER=postmaster@mg.example.com
SMTP_PASSWORD=<relay-password>
SMTP_FROM=TaskFlow <noreply@example.com>
SMTP_TLS=true
```

Gmail specifically needs an **app password** (2FA-enabled accounts reject the
regular password over SMTP): `SMTP_HOST=smtp.gmail.com`, port `587`,
`SMTP_TLS=true`.

## Email design

The HTML part is a 600 px white card on the app's warm-paper canvas
(`#f6f6f4`), with an accent top bar (`#3e6b94` — the app's single signal
accent), a logo + **TaskFlow** wordmark header, a heading, the body copy and
a CTA button, and a footer carrying the **send date** (UTC, e.g.
`Sent on December 22, 2026`) plus a per-flow note (account created / reset
requested). Reset mail additionally shows the raw token in a monospace
copy-paste box. Every mail carries a hidden preheader (the subject) for
inbox previews.

- **Logo**: [`backend/app/services/email_logo.png`](../backend/app/services/email_logo.png)
  — the app's brand mark (Lucide `square-kanban`, the same icon as the
  frontend `BrandMark`) in the app ink colour `#191a1c`, rasterized 64×64
  for a 32 px display (2× retina). It ships inside the backend image and is
  attached as a **CID image** (`cid:taskflow-logo`), so mail renders with no
  reachable image host. If the asset is ever missing, the header degrades
  gracefully to the wordmark alone.
- **Client compatibility**: table-based layout with inline styles only — the
  subset Gmail, Outlook and Apple Mail all render. CTAs are table-cell
  buttons (the only form Outlook renders as a real button). No scripts, no
  external CSS, no web fonts.
- **Plain-text alternative**: same links and token, so stripped/old clients
  lose styling only, never function.
- Regenerating the logo (after a rebrand, say):

```bash
rsvg-convert -w 64 -h 64 logo.svg -o backend/app/services/email_logo.png
```

with `logo.svg` being the Lucide `square-kanban` paths (`rect 18×18 rx 2` at
3,3 + the three kanban columns), `stroke="#191a1c" stroke-width="2"`,
round caps/joins.

## Runtime behaviour

- Sends run on a worker thread (`asyncio.to_thread`) — `smtplib` is
  synchronous, and the event loop must not block on it.
- Connect timeout is **10 s**; any exception (DNS, refused, auth, TLS,
  timeout) is caught, logged as `SMTP send failed for <to>` with traceback
  (logger `taskflow.email`), and **swallowed** — a dead relay never 500s a
  register/reset request.
- In console mode the text body is logged at INFO:
  `[email] to=<addr> subject='…' body=…` — handy for local runs and for
  reading verification tokens straight out of `docker compose logs backend`.

### TLS details

`STARTTLS` uses Python's default SSL context, so the relay certificate is
**verified against the system CA bundle** baked into the backend image.
Consequences:

- A self-signed or internal-CA relay certificate fails the handshake (send
  logged, mail lost). Fix: put the CA into the trust store, or point
  `SSL_CERT_FILE`/`SSL_CERT_DIR` (read by Python's `ssl` module) at a bundle
  that contains it.
- `SMTP_TLS=false` sends everything in plaintext — fine on a trusted LAN or
  inside a tailnet, not across the public internet.

## Interaction with `DEBUG`

With `DEBUG=true`, the raw tokens are *also* returned in API responses
(`debug_verification_token` on register/resend, `debug_token` on
forgot-password), so both email flows are completable without any SMTP
server. That is the local-dev shortcut; on a public host keep `DEBUG=false`
(see the [deployment checklist](DEPLOYMENT.md#checklist-for-a-public-deployment)),
which makes real SMTP delivery the only path — without a relay, password
reset is effectively disabled for real users.

## Troubleshooting

1. **Is mail being sent at all?** `docker compose logs backend | grep -i
   email` — `[email] …` lines mean console mode (`SMTP_HOST` empty);
   `SMTP send failed for …` means a configured relay rejected the connection
   (the traceback right below says why).
2. **`localhost` is the container, not the host.** Compose does not map
   `host.docker.internal`, so an SMTP server on the Docker host must be
   addressed by its LAN/tailnet IP (or add
   `extra_hosts: ["host.docker.internal:host-gateway"]` to the backend
   service).
3. **Auth failures** (`535`/`534`): check `SMTP_USER`/`SMTP_PASSWORD`; an
   unauthenticated relay wants both left empty (no `LOGIN` is sent).
4. **Certificate errors**: see [TLS details](#tls-details) — usually an
   internal CA or a missing intermediate cert on the relay side.
5. **Port 587 egress**: some networks/firewalls block it; the send fails with
   a timeout after 10 s and is logged.
6. **Links point at the wrong origin**: browser-triggered mail follows the
   request `Origin` header — a proxy that strips or rewrites it breaks that;
   for non-browser callers (MCP, scripts) set `APP_URL` to the public
   frontend origin and restart the backend.
7. **Logo not showing**: Gmail/Outlook hide images until the user clicks
   "display images"; the header still carries the wordmark, and the text
   alternative has the link either way.
8. **Spam folder**: plain-text-first mail from a bare relay without
   SPF/DKIM lands there often — align `SMTP_FROM` with a domain whose DNS
   you control.

## See also

- [`docs/DEPLOYMENT.md`](DEPLOYMENT.md) — *Email delivery* (production
  checklist context)
- [`docs/SETUP.md`](SETUP.md) — first-run smoke (verification without SMTP)
- [`backend/DEVIATIONS.md`](../backend/DEVIATIONS.md) — debug-token
  deviations from the API contract