"""Tests for the ASGI entry point."""

import pytest
import uvicorn

from warmly import main as main_module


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
    """The deployed API listens on the host and port its image sets (ADR-0011).

    Logging is configured first, so the privacy rules of ``warmly.logs``
    hold in every environment, and the access log stays off.
    """
    calls, configured = _record_runs(monkeypatch)

    main_module.serve({"WARMLY_HOST": "192.0.2.10", "WARMLY_PORT": "8081"})

    assert calls == [("warmly.main:app", "192.0.2.10", 8081, False)]
    assert configured == [True]


def test_serve_stays_on_loopback_unless_told_otherwise(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Without the image's setting it listens on this machine only."""
    calls, _ = _record_runs(monkeypatch)

    main_module.serve({})

    assert calls == [("warmly.main:app", "127.0.0.1", 8080, False)]


@pytest.mark.parametrize("port", ["", "http", "0", "65536", "-1"])
def test_serve_refuses_a_port_that_is_not_one(
    monkeypatch: pytest.MonkeyPatch, port: str
) -> None:
    """A wrong port stops the process instead of listening somewhere else."""
    calls, _ = _record_runs(monkeypatch)

    with pytest.raises(ValueError, match="WARMLY_PORT"):
        main_module.serve({"WARMLY_PORT": port})

    assert not calls
