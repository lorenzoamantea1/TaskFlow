#!/bin/sh
set -e
alembic upgrade head
# --no-access-log: the WS endpoint carries the access token in its query
# string, and uvicorn's access log would write it (a 30-minute credential)
# to container logs in plaintext. RequestLogMiddleware logs every HTTP
# request (method, path, status, duration — never the query string), and
# ws.py logs connect/disconnect/expiry by user id, so nothing is lost.
#
# --proxy-headers (IMPROVEMENT_PLAN 2.6): behind Caddy/nginx/Traefik every
# request otherwise appears to come from the proxy, making the 10/min auth
# bucket global and losing real client IPs. uvicorn's ProxyHeadersMiddleware
# rewrites scope["client"] from X-Forwarded-For only for trusted peers.
# --forwarded-allow-ips is passed ONLY when TRUSTED_PROXY_CIDRS is non-empty;
# otherwise uvicorn keeps its safe default (trust loopback only) and ignores
# forwarded headers from anyone else.
#
# --workers 1 (IMPROVEMENT_PLAN 5.8) — DO NOT raise this without a relay.
# WebSocket fan-out is per-process: ws_manager keeps its socket dict and the
# outbox dispatches only within one process. With multiple uvicorn workers a
# socket connected to worker A silently never receives events produced by
# worker B — no error, just lost realtime updates. The pin makes the
# constraint explicit so nobody scales workers via this image; multi-worker
# requires a Redis pub/sub relay first (see docs/DEPLOYMENT.md item 8).
set -- app.main:app --host 0.0.0.0 --port 8000 --workers 1 --no-access-log --proxy-headers
if [ -n "${TRUSTED_PROXY_CIDRS}" ]; then
  set -- "$@" --forwarded-allow-ips "${TRUSTED_PROXY_CIDRS}"
fi
exec uvicorn "$@"