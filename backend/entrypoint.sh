#!/bin/sh
set -e
alembic upgrade head
# --no-access-log: the WS endpoint carries the access token in its query
# string, and uvicorn's access log would write it (a 30-minute credential)
# to container logs in plaintext. RequestLogMiddleware logs every HTTP
# request (method, path, status, duration — never the query string), and
# ws.py logs connect/disconnect/expiry by user id, so nothing is lost.
exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --no-access-log