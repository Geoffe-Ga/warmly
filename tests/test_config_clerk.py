"""Settings for the second token issuer, Creekmasons (Clerk) (ADR-0018).

PRD §8, SEC-006. Unset means Clerk tokens are refused: the API fails closed.
"""

import pytest

from warmly.config import (
    DEFAULT_CLERK_REQUIRED_FEATURE,
    ClerkSettings,
    SettingsError,
    load_settings,
)

PROD_URL = "postgresql://warmly_api@db.internal.example:5432/warmly?sslmode=require"
PRODUCTION = {
    "WARMLY_ENV": "production",
    "WARMLY_DATABASE_URL": PROD_URL,
    "WARMLY_AUTH_ISSUER": "https://project.auth.example/auth/v1",
}
CLERK_ISSUER = "https://clerk.example.test"
APP_ORIGIN = "https://warmly.example.test"
CLERK = {
    "WARMLY_CLERK_ISSUER": CLERK_ISSUER,
    "WARMLY_CLERK_AUTHORIZED_PARTIES": APP_ORIGIN,
}


def test_clerk_is_off_unless_configured() -> None:
    """No issuer means no Clerk token is ever accepted (fail closed)."""
    assert load_settings({}).clerk is None
    assert load_settings(PRODUCTION).clerk is None


def test_a_configured_issuer_is_read_with_its_parties_and_feature() -> None:
    """The three variables become one group of settings."""
    settings = load_settings(
        PRODUCTION
        | CLERK
        | {
            "WARMLY_CLERK_AUTHORIZED_PARTIES": (
                f" {APP_ORIGIN} , https://other.example.test "
            ),
            "WARMLY_CLERK_REQUIRED_FEATURE": "warmly_plus",
        }
    )

    assert settings.clerk == ClerkSettings(
        issuer=CLERK_ISSUER,
        authorized_parties=(APP_ORIGIN, "https://other.example.test"),
        required_feature="warmly_plus",
    )
    assert settings.clerk.jwks_url == CLERK_ISSUER + "/.well-known/jwks.json"


@pytest.mark.parametrize("value", [None, ""])
def test_the_required_feature_defaults_to_warmly(value: str | None) -> None:
    """Most deployments need set nothing for the feature; empty means unset."""
    extra = {} if value is None else {"WARMLY_CLERK_REQUIRED_FEATURE": value}
    settings = load_settings(PRODUCTION | CLERK | extra)

    assert settings.clerk is not None
    assert settings.clerk.required_feature == DEFAULT_CLERK_REQUIRED_FEATURE == "warmly"


def test_a_trailing_slash_on_the_issuer_is_dropped() -> None:
    """``iss`` is compared exactly, so the configured form is normalised."""
    settings = load_settings(
        PRODUCTION | CLERK | {"WARMLY_CLERK_ISSUER": CLERK_ISSUER + "/"}
    )

    assert settings.clerk is not None
    assert settings.clerk.issuer == CLERK_ISSUER


@pytest.mark.parametrize(
    "issuer",
    [
        "ftp://clerk.example.test",
        "https://",
        "https://clerk.example.test/some/path",
        "https://clerk.example.test?x=1",
        "https://clerk.example.test#x",
        "https://user@clerk.example.test",
        "https://clerk.example.test:notaport",
        "https://clerk.example.test:0",
        "clerk.example.test",
    ],
)
def test_an_issuer_that_is_not_an_origin_is_refused(issuer: str) -> None:
    """The Frontend API is an origin: no path, query, fragment or user."""
    with pytest.raises(SettingsError, match="WARMLY_CLERK_ISSUER"):
        load_settings(CLERK | {"WARMLY_CLERK_ISSUER": issuer})


@pytest.mark.parametrize(
    "issuer", ["http://clerk.example.test", "https://localhost", "https://127.0.0.1"]
)
def test_production_refuses_an_insecure_or_local_clerk_issuer(issuer: str) -> None:
    """Production trusts only an https issuer on another machine."""
    with pytest.raises(SettingsError, match="WARMLY_CLERK_ISSUER"):
        load_settings(PRODUCTION | CLERK | {"WARMLY_CLERK_ISSUER": issuer})


def test_development_may_use_a_plain_http_clerk_issuer() -> None:
    """A local stand-in can be plain HTTP outside production."""
    settings = load_settings(
        CLERK
        | {
            "WARMLY_CLERK_ISSUER": "http://127.0.0.1:9999",
            "WARMLY_CLERK_AUTHORIZED_PARTIES": "http://localhost:5173",
        }
    )

    assert settings.clerk is not None
    assert settings.clerk.issuer == "http://127.0.0.1:9999"


def test_the_clerk_issuer_must_differ_from_the_supabase_issuer() -> None:
    """One issuer cannot be trusted under two sets of rules."""
    with pytest.raises(SettingsError, match="must differ"):
        load_settings(
            PRODUCTION
            | CLERK
            | {"WARMLY_CLERK_ISSUER": "https://project.auth.example"}
            | {"WARMLY_AUTH_ISSUER": "https://project.auth.example"}
        )


@pytest.mark.parametrize("parties", ["", " ", ",", " , "])
def test_an_issuer_without_authorized_parties_is_refused(parties: str) -> None:
    """Without an ``azp`` allowlist any site could use a stolen token (CSRF)."""
    with pytest.raises(SettingsError, match="WARMLY_CLERK_AUTHORIZED_PARTIES"):
        load_settings(CLERK | {"WARMLY_CLERK_AUTHORIZED_PARTIES": parties})


def test_parties_without_an_issuer_are_refused() -> None:
    """Half a configuration is a mistake, not a choice."""
    with pytest.raises(SettingsError, match="WARMLY_CLERK_ISSUER"):
        load_settings({"WARMLY_CLERK_AUTHORIZED_PARTIES": APP_ORIGIN})


@pytest.mark.parametrize(
    "party",
    [
        "warmly.example.test",
        "https://warmly.example.test/",
        "https://warmly.example.test/app",
        "https://warmly.example.test?x",
        "https://*.example.test",
        "*",
        "null",
    ],
)
def test_a_party_that_is_not_an_exact_origin_is_refused(party: str) -> None:
    """``azp`` is compared exactly to an origin; no pattern is accepted."""
    with pytest.raises(SettingsError, match="WARMLY_CLERK_AUTHORIZED_PARTIES"):
        load_settings(CLERK | {"WARMLY_CLERK_AUTHORIZED_PARTIES": party})


def test_production_refuses_a_plain_http_party() -> None:
    """In production every allowed origin is https."""
    with pytest.raises(SettingsError, match="WARMLY_CLERK_AUTHORIZED_PARTIES"):
        load_settings(
            PRODUCTION
            | CLERK
            | {"WARMLY_CLERK_AUTHORIZED_PARTIES": "http://warmly.example.test"}
        )


@pytest.mark.parametrize("feature", ["u:warmly", "a,b", "has space", "x" * 65])
def test_a_feature_that_is_not_a_plain_slug_is_refused(feature: str) -> None:
    """The slug is compared to ``u:<slug>`` entries; it may not contain separators."""
    with pytest.raises(SettingsError, match="WARMLY_CLERK_REQUIRED_FEATURE"):
        load_settings(CLERK | {"WARMLY_CLERK_REQUIRED_FEATURE": feature})


def test_clerk_error_messages_never_echo_the_value() -> None:
    """A misconfiguration is reported by name, never by value."""
    with pytest.raises(SettingsError) as raised:
        load_settings(CLERK | {"WARMLY_CLERK_ISSUER": "https://secret-host.example/x"})

    assert "secret-host" not in str(raised.value)
