"""Log sanitising: redact credential-looking query parameters from records.

The WS endpoint carries the access token in its query string, and uvicorn's
protocol logger writes the full handshake path (query string included) to the
`uvicorn.error` logger at INFO — which would persist 30-minute credentials in
container logs. This filter rewrites `token=…` (and similar credential
parameters) before the record reaches any handler. It is defence in depth:
the entrypoint also disables uvicorn's access log.
"""
from __future__ import annotations

import logging
import re

_CREDENTIAL_PARAMS = re.compile(
    r"\b(token|secret|password|api[_-]?key)=[^&\s\"']+", re.IGNORECASE
)


class CredentialScrubFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        try:
            if isinstance(record.msg, str):
                record.msg = _CREDENTIAL_PARAMS.sub(r"\1=<redacted>", record.msg)
            args = record.args
            if isinstance(args, tuple):
                record.args = tuple(
                    _CREDENTIAL_PARAMS.sub(r"\1=<redacted>", a) if isinstance(a, str) else a
                    for a in args
                )
            elif isinstance(args, dict):
                record.args = {
                    k: _CREDENTIAL_PARAMS.sub(r"\1=<redacted>", v) if isinstance(v, str) else v
                    for k, v in args.items()
                }
        except Exception:  # pragma: no cover - sanitising must never break logging
            pass
        return True


def install_log_scrubbing() -> None:
    """Attach the filter to uvicorn's loggers (idempotent)."""
    scrubber = CredentialScrubFilter()
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        logger = logging.getLogger(name)
        if not any(isinstance(f, CredentialScrubFilter) for f in logger.filters):
            logger.addFilter(scrubber)