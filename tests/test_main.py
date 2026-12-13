"""Tests for the ASGI entry point."""

import importlib

import pytest
import uvicorn

from warmly import main as main_module
from warmly.config import SettingsError


def test_app_is_importable_by_an_asgi_server() -> None:
    """``warmly.main:app`` is the documented entry point."""
    assert main_module.app.title == "Warmly API"


def test_main_serves_on_loopback_only(monkeypatch: pytest.MonkeyPatch) -> None:
    """Local development must not listen on external interfaces."""
    calls: list[tuple[str, str, int, bool]] = []

    def fake_run(target: str, *, host: str, port: int, access_log: bool) -> None:
        """Record how the server would have been started."""
        calls.append((target, host, port, access_log))

    configured: list[bool] = []
    monkeypatch.setattr(uvicorn, "run", fake_run)
    monkeypatch.setattr(
        main_module, "configure_logging", lambda: configured.append(True)
    )

    main_module.main()

    # The access log is off: it would record concrete paths and query strings.
    assert calls == [("warmly.main:app", "127.0.0.1", 8000, False)]
    assert configured == [True]


def _record_runs(
    monkeypatch: pytest.MonkeyPatch,
) -> tuple[list[tuple[str, str, int, bool]], list[bool]]:
    """Replace the server and the logging setup with recorders."""
    calls: list[tuple[str, str, int, bool]] = []

    def fake_run(target: str, *, host: str, port: int, access_log: bool) -> None:
        """Record how the server would have been started."""
        calls.append((target, host, port, access_log))

    configured: list[bool] = []
    monkeypatch.setattr(uvicorn, "run", fake_run)
    monkeypatch.setattr(
        main_module, "configure_logging", lambda: configured.append(True)
    )
    return calls, configured


def test_serve_listens_where_the_container_says(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The deployed API listens on the host and port its image sets (ADR-0020).

    Logging is configured first, so the privacy rules of ``warmly.logs``
    hold in every environment, and the access log stays off.
    """
    calls, configured = _record_runs(monkeypatch)

    main_module.serve({"WARMLY_HOST": "192.0.2.10", "WARMLY_PORT": "8081"})

    assert calls == [("warmly.main:app", "192.0.2.10", 8081, False)]
    assert configured == [True]


def test_serve_prefers_the_port_the_platform_gives(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Railway injects ``PORT``; it wins over the image's ``WARMLY_PORT``."""
    calls, _ = _record_runs(monkeypatch)

    main_module.serve({"WARMLY_HOST": "0.0.0.0", "WARMLY_PORT": "8080", "PORT": "7311"})

    assert calls == [("warmly.main:app", "0.0.0.0", 7311, False)]


def test_serve_stays_on_loopback_unless_told_otherwise(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Without the image's setting it listens on this machine only."""
    calls, _ = _record_runs(monkeypatch)

    main_module.serve({})

    assert calls == [("warmly.main:app", "127.0.0.1", 8080, False)]


@pytest.mark.parametrize("port", ["", "http", "0", "65536", "-1", "80 "])
@pytest.mark.parametrize("name", ["WARMLY_PORT", "PORT"])
def test_serve_refuses_a_port_that_is_not_one(
    monkeypatch: pytest.MonkeyPatch, name: str, port: str
) -> None:
    """A wrong port stops the process instead of listening somewhere else."""
    calls, _ = _record_runs(monkeypatch)

    with pytest.raises(ValueError, match="PORT must be a port number") as error:
        main_module.serve({name: port})

    assert name in str(error.value)
    assert not calls


@pytest.mark.parametrize(
    "name", ["WARMLY_MIGRATION_DATABASE_URL", "WARMLY_API_LOGIN_PASSWORD"]
)
def test_serve_refuses_to_run_with_a_release_only_secret(
    monkeypatch: pytest.MonkeyPatch, name: str
) -> None:
    """The running API never holds the admin URL or the login password.

    They are for the pre-deploy step only. The image starts through
    ``warmly.entrypoint``, which removes them; if anything starts the server
    another way with them still set, it stops instead of serving. The
    message names the variable, never its value.
    """
    calls, _ = _record_runs(monkeypatch)

    with pytest.raises(SettingsError, match=name) as error:
        main_module.serve({name: "postgresql://admin@db.example/canary-value"})

    assert "canary-value" not in str(error.value)
    assert not calls


@pytest.mark.parametrize(
    "name", ["WARMLY_MIGRATION_DATABASE_URL", "WARMLY_API_LOGIN_PASSWORD"]
)
def test_the_module_refuses_to_build_the_app_with_a_release_only_secret(
    monkeypatch: pytest.MonkeyPatch, name: str
) -> None:
    """An ASGI server pointed at ``warmly.main:app`` is refused as well.

    Importing the module builds the application. The check comes first, so
    no setting is read in a process that holds one of these, whether or not
    it was started through the entrypoint.
    """
    built: list[bool] = []
    monkeypatch.setenv(name, "canary-value")
    monkeypatch.setattr("warmly.app.create_app", lambda: built.append(True))

    with pytest.raises(SettingsError, match=name) as error:
        importlib.reload(main_module)

    assert "canary-value" not in str(error.value)
    assert not built
    monkeypatch.undo()
    importlib.reload(main_module)
