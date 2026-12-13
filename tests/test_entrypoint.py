"""The image's command: start the API without the release-only secrets."""

import sys
from collections.abc import Mapping, Sequence

import pytest

from warmly import entrypoint
from warmly.config import RELEASE_ONLY_VARS


def test_the_release_only_variables_are_the_admin_url_and_the_login_password() -> None:
    """Both are needed by the pre-deploy step and by nothing that serves."""
    assert RELEASE_ONLY_VARS == (
        "WARMLY_MIGRATION_DATABASE_URL",
        "WARMLY_API_LOGIN_PASSWORD",
    )


def test_without_release_secrets_keeps_everything_else() -> None:
    """Only the two release-only variables go; the API's own settings stay."""
    env = {
        "WARMLY_DATABASE_URL": "postgresql://warmly_api_login@db/x?sslmode=require",
        "WARMLY_MIGRATION_DATABASE_URL": "postgresql://postgres@db/x",
        "WARMLY_API_LOGIN_PASSWORD": "a" * 32,
        "PORT": "8080",
    }

    assert entrypoint.without_release_secrets(env) == {
        "WARMLY_DATABASE_URL": "postgresql://warmly_api_login@db/x?sslmode=require",
        "PORT": "8080",
    }
    # The caller's mapping is left as it was.
    assert "WARMLY_API_LOGIN_PASSWORD" in env


def test_a_variable_that_only_starts_like_a_release_secret_is_kept() -> None:
    """Names are matched whole, never by how they begin.

    Matching by prefix would one day remove a setting the server needs, or
    leave a secret in place because its name grew.
    """
    lookalikes = dict.fromkeys(
        (
            "WARMLY_API_LOGIN_PASSWORD_X",
            "WARMLY_MIGRATION_DATABASE_URL_OLD",
            "XWARMLY_API_LOGIN_PASSWORD",
        ),
        "kept",
    )
    env = lookalikes | {"WARMLY_API_LOGIN_PASSWORD": "a" * 32}

    assert entrypoint.without_release_secrets(env) == lookalikes


def test_main_replaces_the_process_with_the_server_in_a_clean_environment() -> None:
    """The server starts as a new program, so its environment never held them.

    Removing a variable from ``os.environ`` does not remove it from the
    environment the process was started with (``/proc/<pid>/environ``).
    Starting the server with ``execve`` and a cleaned copy does.
    """
    calls: list[tuple[str, Sequence[str], Mapping[str, str]]] = []

    def fake_execve(path: str, args: Sequence[str], env: Mapping[str, str]) -> None:
        """Record the program that would replace this one."""
        calls.append((path, list(args), dict(env)))

    entrypoint.main(
        {"WARMLY_API_LOGIN_PASSWORD": "b" * 32, "PORT": "7311"}, execve=fake_execve
    )

    assert calls == [
        (
            sys.executable,
            [sys.executable, "-c", "from warmly.main import serve; serve()"],
            {"PORT": "7311"},
        )
    ]


def test_main_reads_the_process_environment_by_default(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Called as the image's command, it cleans this process's environment."""
    monkeypatch.setenv("WARMLY_MIGRATION_DATABASE_URL", "postgresql://postgres@db/x")
    monkeypatch.setenv("WARMLY_ENTRYPOINT_PROBE", "kept")
    seen: list[Mapping[str, str]] = []

    def fake_execve(_path: str, _args: Sequence[str], env: Mapping[str, str]) -> None:
        """Record the environment the server would start with."""
        seen.append(dict(env))

    entrypoint.main(execve=fake_execve)

    assert seen[0]["WARMLY_ENTRYPOINT_PROBE"] == "kept"
    assert "WARMLY_MIGRATION_DATABASE_URL" not in seen[0]
