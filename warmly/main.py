"""ASGI entry point for the Warmly API.

Run locally with ``python -m warmly.main`` or point an ASGI server at
``warmly.main:app``.
"""

import os
from collections.abc import Mapping

import uvicorn

from warmly.app import create_app
from warmly.logs import configure_logging

app = create_app()

DEV_HOST = "127.0.0.1"
DEV_PORT = 8000

# Where a deployed API listens. The image sets the host to every interface,
# the only address the platform's proxy can reach (ADR-0011); unset, it is
# this machine only.
HOST_VAR = "WARMLY_HOST"
PORT_VAR = "WARMLY_PORT"
SERVE_PORT = 8080
_HIGHEST_PORT = 65535
_BAD_PORT = "WARMLY_PORT must be a port number from 1 to 65535"


def main() -> None:
    """Serve the API on the loopback interface for local development.

    Uvicorn's own access log is turned off because it records the concrete
    path and query string. ``RequestLogMiddleware`` logs each request instead,
    using the route template only.
    """
    configure_logging()
    uvicorn.run("warmly.main:app", host=DEV_HOST, port=DEV_PORT, access_log=False)


def _port(value: str) -> int:
    """Read a TCP port number.

    Raises:
        ValueError: If it is not a whole number from 1 to 65535.
    """
    if not value.isdigit() or not 1 <= int(value) <= _HIGHEST_PORT:
        raise ValueError(_BAD_PORT)
    return int(value)


def serve(env: Mapping[str, str] | None = None) -> None:
    """Serve the API in a deployed environment.

    The container's command (``deploy/api/Dockerfile``). Logging is
    configured first, as in development, so the same privacy rules hold, and
    Uvicorn's access log stays off.

    Args:
        env: Variables to read; defaults to the process environment.
            ``WARMLY_HOST`` (default: loopback) and ``WARMLY_PORT``
            (default: 8080).

    Raises:
        ValueError: If ``WARMLY_PORT`` is not a port number.
    """
    source = os.environ if env is None else env
    host = source.get(HOST_VAR, DEV_HOST)
    port = _port(source.get(PORT_VAR, str(SERVE_PORT)))
    configure_logging()
    uvicorn.run("warmly.main:app", host=host, port=port, access_log=False)


if __name__ == "__main__":
    main()
