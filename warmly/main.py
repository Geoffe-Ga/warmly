"""ASGI entry point for the Warmly API.

Run locally with ``python -m warmly.main`` or point an ASGI server at
``warmly.main:app``. A deployed API starts through ``warmly.entrypoint``,
which runs :func:`serve`.
"""

import os
from collections.abc import Mapping

import uvicorn

from warmly.app import create_app
from warmly.config import RELEASE_ONLY_VARS, SettingsError
from warmly.logs import configure_logging

_RELEASE_VARIABLE_PRESENT = (
    "{} is set. It is for the pre-deploy release step only: start the API "
    "with 'python -m warmly.entrypoint', which removes it."
)


def refuse_release_variables(source: Mapping[str, str]) -> None:
    """Stop if a release-only secret is in the environment.

    Args:
        source: The variables to look at.

    Raises:
        SettingsError: If one is set. The message names the variable, never
            its value.
    """
    for name in RELEASE_ONLY_VARS:
        if name in source:
            raise SettingsError(_RELEASE_VARIABLE_PRESENT.format(name))


# Before the application is built, so that no setting is read in a process
# that holds a release-only secret, however the module came to be imported
# (an ASGI server pointed at ``warmly.main:app``, as well as ``serve``).
refuse_release_variables(os.environ)
app = create_app()

DEV_HOST = "127.0.0.1"
DEV_PORT = 8000

# Where a deployed API listens (ADR-0020). Railway gives the port in
# ``PORT``; the image sets ``WARMLY_HOST`` to every interface, the only
# address the platform's proxy can reach, and ``WARMLY_PORT`` as a fallback.
# Unset, it is this machine only.
HOST_VAR = "WARMLY_HOST"
PORT_VAR = "WARMLY_PORT"
PLATFORM_PORT_VAR = "PORT"
SERVE_PORT = 8080
_HIGHEST_PORT = 65535
_BAD_PORT = "{} must be a port number from 1 to 65535"


def main() -> None:
    """Serve the API on the loopback interface for local development.

    Uvicorn's own access log is turned off because it records the concrete
    path and query string. ``RequestLogMiddleware`` logs each request instead,
    using the route template only.
    """
    configure_logging()
    uvicorn.run("warmly.main:app", host=DEV_HOST, port=DEV_PORT, access_log=False)


def _port(source: Mapping[str, str]) -> int:
    """Read the TCP port: ``PORT`` if set, else ``WARMLY_PORT``, else 8080.

    Raises:
        ValueError: If the chosen value is not a whole number from 1 to 65535.
    """
    name = PLATFORM_PORT_VAR if PLATFORM_PORT_VAR in source else PORT_VAR
    value = source.get(name, str(SERVE_PORT))
    if not value.isdigit() or not 1 <= int(value) <= _HIGHEST_PORT:
        raise ValueError(_BAD_PORT.format(name))
    return int(value)


def serve(env: Mapping[str, str] | None = None) -> None:
    """Serve the API in a deployed environment.

    Run by ``warmly.entrypoint``, the image's command
    (``deploy/api/Dockerfile``). Logging is configured first, as in
    development, so the same privacy rules hold, and Uvicorn's access log
    stays off.

    Args:
        env: Variables to read; defaults to the process environment.
            ``WARMLY_HOST`` (default: loopback), and ``PORT`` or else
            ``WARMLY_PORT`` (default: 8080).

    Raises:
        SettingsError: If a release-only secret is in the environment.
        ValueError: If the port is not a port number.
    """
    source = os.environ if env is None else env
    refuse_release_variables(source)
    host = source.get(HOST_VAR, DEV_HOST)
    port = _port(source)
    configure_logging()
    uvicorn.run("warmly.main:app", host=host, port=port, access_log=False)


if __name__ == "__main__":
    main()
