"""The one origin the API answers cross-origin requests from (ADR-0020).

The PWA is served from its own origin and calls the API on another, so the
API must allow exactly that origin, and nothing else (PRD SEC-007).
Production requires it; elsewhere, unset means no CORS headers at all.
"""

import pytest

from warmly.config import SettingsError, load_settings

APP = "https://warmly.example.test"
PRODUCTION = {
    "WARMLY_ENV": "production",
    "WARMLY_DATABASE_URL": "postgresql://warmly_api_login@db.example.test/w?sslmode=require",
    "WARMLY_CLERK_ISSUER": "https://clerk.example.test",
    "WARMLY_CLERK_AUTHORIZED_PARTIES": APP,
    "WARMLY_APP_ORIGIN": APP,
}


def test_production_reads_the_app_origin() -> None:
    """The deployed API answers its app, by exact origin."""
    assert load_settings(PRODUCTION).app_origin == APP


def test_production_requires_the_app_origin() -> None:
    """Without it the app could not call the API at all; it stops instead."""
    env = {
        key: value for key, value in PRODUCTION.items() if key != "WARMLY_APP_ORIGIN"
    }

    with pytest.raises(SettingsError, match="WARMLY_APP_ORIGIN is required"):
        load_settings(env)


@pytest.mark.parametrize("environment", ["development", "test"])
def test_outside_production_unset_means_no_cross_origin_access(
    environment: str,
) -> None:
    """The dev server and the tests run the app and the API side by side."""
    assert load_settings({"WARMLY_ENV": environment}).app_origin is None


def test_a_trailing_slash_and_spaces_are_dropped() -> None:
    """A browser's Origin header never ends in a slash."""
    env = PRODUCTION | {"WARMLY_APP_ORIGIN": f" {APP}/ "}

    assert load_settings(env).app_origin == APP


@pytest.mark.parametrize(
    "origin",
    [
        "*",
        "null",
        "warmly.example.test",
        "https://*.example.test",
        f"{APP}/app",
        f"{APP}?x=1",
        f"{APP}#top",
        "https://user@warmly.example.test",
        f"{APP},https://evil.example.test",
        f"{APP} https://evil.example.test",
        "ftp://warmly.example.test",
    ],
)
def test_anything_but_one_exact_origin_is_refused(origin: str) -> None:
    """No wildcard, list, path or other scheme, and the value is not echoed."""
    env = {"WARMLY_ENV": "development", "WARMLY_APP_ORIGIN": origin}

    with pytest.raises(SettingsError, match="WARMLY_APP_ORIGIN must be") as error:
        load_settings(env)

    if origin not in {"*", "null"}:
        assert origin not in str(error.value)


@pytest.mark.parametrize(
    "origin", ["http://warmly.example.test", "https://localhost", "https://127.0.0.1"]
)
def test_production_refuses_plain_http_or_this_machine(origin: str) -> None:
    """The deployed app is on https, on another machine."""
    env = PRODUCTION | {
        "WARMLY_APP_ORIGIN": origin,
        "WARMLY_CLERK_AUTHORIZED_PARTIES": f"{APP},{origin}".replace("http:", "https:"),
    }

    with pytest.raises(SettingsError, match="WARMLY_APP_ORIGIN must be"):
        load_settings(env)


def test_development_may_use_plain_http() -> None:
    """A local preview of the app runs on http://localhost."""
    env = {"WARMLY_ENV": "development", "WARMLY_APP_ORIGIN": "http://localhost:4173"}

    assert load_settings(env).app_origin == "http://localhost:4173"


def test_the_app_origin_must_be_one_the_tokens_may_come_from() -> None:
    """A Creekmasons token names the page it was made for in ``azp``.

    If the app's origin is not an authorized party, every request it sends
    would be refused, so the setting is refused instead.
    """
    env = PRODUCTION | {"WARMLY_APP_ORIGIN": "https://other.example.test"}

    with pytest.raises(SettingsError, match="WARMLY_CLERK_AUTHORIZED_PARTIES"):
        load_settings(env)
