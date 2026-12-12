"""The API image's command: start the server without the release secrets.

Railway gives a service's variables to both its pre-deploy step and the
running server (ADR-0020). The pre-deploy step (``warmly.db.release``) needs
the administrative database URL and the API login role's password; the
server needs neither and must never hold them. This module removes both and
replaces itself with the server, so the server's process starts in an
environment that never contained them. (Deleting a variable from
``os.environ`` would not do: the environment a process started with stays
readable in ``/proc/<pid>/environ``.)

It imports nothing that builds the application, so no setting is read
before the secrets are gone.
"""

import os
import sys
from collections.abc import Callable, Mapping

from warmly.config import RELEASE_ONLY_VARS

# The program that replaces this one: the deployed server.
SERVE_CODE = "from warmly.main import serve; serve()"

Exec = Callable[[str, list[str], dict[str, str]], object]


def without_release_secrets(env: Mapping[str, str]) -> dict[str, str]:
    """Copy an environment without the release-only variables.

    Args:
        env: The environment to copy; it is not changed.

    Returns:
        Every other variable, as it was.
    """
    return {name: value for name, value in env.items() if name not in RELEASE_ONLY_VARS}


def main(env: Mapping[str, str] | None = None, *, execve: Exec = os.execve) -> None:
    """Replace this process with the server, in a cleaned environment.

    Args:
        env: The environment to clean; defaults to the process environment.
        execve: How to replace the process. Tests pass a recorder.
    """
    clean = without_release_secrets(os.environ if env is None else env)
    execve(sys.executable, [sys.executable, "-c", SERVE_CODE], clean)


if __name__ == "__main__":
    main()
