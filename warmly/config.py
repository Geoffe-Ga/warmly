"""Typed settings read from the environment.

Development has safe local defaults so the API starts with no configuration.
Without a Creekmasons (Clerk) issuer it then accepts no token at all: nobody
can sign in, and nothing is trusted by default. Production has no defaults:
a missing value, or a development default, stops the process at startup
instead of running with the wrong database or no way to sign in (PRD §8).
"""

import os
import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from ipaddress import ip_address
from typing import Literal
from urllib.parse import SplitResult, parse_qs, urlsplit

Environment = Literal["development", "test", "production"]

ENVIRONMENTS: tuple[Environment, ...] = ("development", "test", "production")

# The database started by docker-compose.dev.yml. It accepts local connections
# without a password, so no credential appears in the code or the repository.
DEV_DATABASE_URL = "postgresql://warmly_admin@127.0.0.1:5432/warmly_dev"

# Names that can only mean "this machine", which production must never use.
_LOCAL_NAMES = frozenset({"localhost", ""})

_JWKS_PATH = "/.well-known/jwks.json"

ENV_VAR = "WARMLY_ENV"
DATABASE_URL_VAR = "WARMLY_DATABASE_URL"
CLERK_ISSUER_VAR = "WARMLY_CLERK_ISSUER"
CLERK_PARTIES_VAR = "WARMLY_CLERK_AUTHORIZED_PARTIES"
CLERK_FEATURE_VAR = "WARMLY_CLERK_REQUIRED_FEATURE"
APP_ORIGIN_VAR = "WARMLY_APP_ORIGIN"

# Read only by the pre-deploy release step (``warmly.db.release``): the
# administrative connection that applies migrations, and the password it
# gives the API's login role (ADR-0020). The running API must never hold
# either, so ``warmly.entrypoint`` removes them before the server starts and
# ``warmly.main.serve`` refuses to start while one is set.
MIGRATION_DATABASE_URL_VAR = "WARMLY_MIGRATION_DATABASE_URL"
API_LOGIN_CREDENTIAL_VAR = "WARMLY_API_LOGIN_PASSWORD"
RELEASE_ONLY_VARS: tuple[str, ...] = (
    MIGRATION_DATABASE_URL_VAR,
    API_LOGIN_CREDENTIAL_VAR,
)

# The Clerk Billing feature a Creekmasons account needs to use Warmly
# (ADR-0018). A session token lists it in ``fea`` as ``u:warmly``.
DEFAULT_CLERK_REQUIRED_FEATURE = "warmly"
# A feature slug: no scope prefix, no separator, nothing to pattern-match.
_FEATURE_SLUG = re.compile(r"[A-Za-z0-9_-]{1,64}")

_UNKNOWN_ENVIRONMENT = "WARMLY_ENV must be one of: development, test, production"
_MISSING_DATABASE_URL = "WARMLY_DATABASE_URL is required in production"
_UNENCRYPTED_DATABASE_IN_PRODUCTION = (
    "{} must set sslmode to require, verify-ca or verify-full in production"
)
# libpq sslmode values that guarantee an encrypted connection. The weaker
# modes (prefer, allow, disable) can all end up in plain text.
_ENCRYPTED_SSL_MODES = frozenset({"require", "verify-ca", "verify-full"})
_LOCAL_DATABASE_IN_PRODUCTION = "{} must not point at a local database in production"


_MALFORMED_CLERK_ISSUER = (
    "WARMLY_CLERK_ISSUER must be an http(s) origin: a host, no path, query, "
    "fragment or user"
)
_INSECURE_CLERK_ISSUER = (
    "WARMLY_CLERK_ISSUER must be an https origin that is not on this machine "
    "in production"
)
_CLERK_ISSUER_WITHOUT_PARTIES = (
    "WARMLY_CLERK_AUTHORIZED_PARTIES is required when WARMLY_CLERK_ISSUER is set"
)
_CLERK_PARTIES_WITHOUT_ISSUER = (
    "WARMLY_CLERK_AUTHORIZED_PARTIES is set but WARMLY_CLERK_ISSUER is not"
)
_MALFORMED_CLERK_PARTY = (
    "WARMLY_CLERK_AUTHORIZED_PARTIES must list exact origins, separated by "
    "commas (https in production)"
)
_MALFORMED_CLERK_FEATURE = (
    "WARMLY_CLERK_REQUIRED_FEATURE must be a feature slug: letters, digits, "
    "_ or -, at most 64"
)
_MISSING_CLERK = (
    "WARMLY_CLERK_ISSUER and WARMLY_CLERK_AUTHORIZED_PARTIES are required in production"
)


_MISSING_APP_ORIGIN = "WARMLY_APP_ORIGIN is required in production"
_MALFORMED_APP_ORIGIN = (
    "WARMLY_APP_ORIGIN must be one exact origin: a scheme and a host, no "
    "path, query, fragment, user, list or wildcard (https on another machine "
    "in production)"
)
_APP_ORIGIN_NOT_A_PARTY = (
    "WARMLY_APP_ORIGIN must also be in WARMLY_CLERK_AUTHORIZED_PARTIES, or no "
    "token the app sends would be accepted"
)


class SettingsError(ValueError):
    """Raised when the environment does not describe a safe configuration."""


@dataclass(frozen=True)
class ClerkSettings:
    """The Creekmasons (Clerk) issuer, the only one the API trusts (ADR-0019)."""

    # The exact `iss` of a Clerk session token: the instance's Frontend API
    # origin, with no trailing slash.
    issuer: str
    # The origins a token's `azp` may name. Anything else is refused.
    authorized_parties: tuple[str, ...]
    # The Clerk Billing feature slug a token's `fea` must hold as `u:<slug>`.
    required_feature: str = DEFAULT_CLERK_REQUIRED_FEATURE

    @property
    def jwks_url(self) -> str:
        """Where the Clerk instance publishes its session-token public keys."""
        return self.issuer + _JWKS_PATH


@dataclass(frozen=True)
class Settings:
    """Runtime configuration for the API."""

    environment: Environment
    # Kept out of repr(): a connection URL can contain a password.
    database_url: str = field(repr=False)
    # The token issuer, or ``None`` (never in production): then no token is
    # accepted, and nobody can sign in.
    clerk: ClerkSettings | None = None
    # The one origin the app is served from, which the API answers
    # cross-origin requests from (ADR-0020). ``None`` (never in production):
    # no CORS headers are sent.
    app_origin: str | None = None


def read_environment(env: Mapping[str, str]) -> Environment:
    """Read and validate the environment name (``development`` if unset).

    Raises:
        SettingsError: If it is not one of ``ENVIRONMENTS``.
    """
    name = env.get(ENV_VAR, "development")
    for environment in ENVIRONMENTS:
        if name == environment:
            return environment
    raise SettingsError(_UNKNOWN_ENVIRONMENT)


def _is_local(database_url: str) -> bool:
    """Report whether a connection URL targets this machine.

    A guard-rail against misconfiguration, not a security boundary. It covers
    a missing host, ``localhost``, any loopback or unspecified IP address, and
    a ``host`` query parameter, which libpq lets override the URL's host.
    """
    parts = urlsplit(database_url)
    if "host" in parse_qs(parts.query):
        return True
    host = parts.hostname or ""
    if host in _LOCAL_NAMES:
        return True
    try:
        address = ip_address(host)
    except ValueError:
        return False
    return address.is_loopback or address.is_unspecified


def _requires_tls(database_url: str) -> bool:
    """Report whether a connection URL insists on an encrypted connection."""
    modes = parse_qs(urlsplit(database_url).query).get("sslmode", [])
    return len(modes) == 1 and modes[0] in _ENCRYPTED_SSL_MODES


def check_production_database_url(database_url: str, name: str) -> None:
    """Refuse a connection URL production must not use.

    Used for the API's own URL and for the release step's administrative
    one (``warmly.db.release``), so both are held to the same rules.

    Args:
        database_url: The URL to check.
        name: The variable it came from, for the message. The URL itself is
            never repeated: it can hold a password.

    Raises:
        SettingsError: If it points at this machine or does not insist on
            an encrypted connection.
    """
    if _is_local(database_url):
        raise SettingsError(_LOCAL_DATABASE_IN_PRODUCTION.format(name))
    if not _requires_tls(database_url):
        raise SettingsError(_UNENCRYPTED_DATABASE_IN_PRODUCTION.format(name))


def _port_is_valid(parts: SplitResult) -> bool:
    """Report whether a URL's port, if any, is a real port number."""
    try:
        port = parts.port
    except ValueError:
        return False
    return port is None or port > 0


def _is_origin(url: str, *, production: bool) -> bool:
    """Report whether a URL is exactly an http(s) origin (https in production).

    Args:
        url: The candidate.
        production: Whether only ``https`` is allowed.

    Returns:
        ``True`` for ``scheme://host[:port]`` and nothing more: no path,
        query, fragment, user or wildcard.
    """
    parts = urlsplit(url)
    allowed = {"https"} if production else {"http", "https"}
    if parts.scheme not in allowed or not parts.hostname or "*" in url:
        return False
    # Rebuilding the origin and comparing rejects any path, query, fragment
    # or trailing slash; a user name is refused on its own.
    exact = f"{parts.scheme}://{parts.netloc}" == url and parts.username is None
    return exact and _port_is_valid(parts)


def _clerk_issuer(source: Mapping[str, str], environment: Environment) -> str:
    """Read and validate the Clerk issuer, or return ``""`` when unset.

    Raises:
        SettingsError: If it is not an origin, or in production not an
            https origin on another machine.
    """
    issuer = source.get(CLERK_ISSUER_VAR, "").strip().rstrip("/")
    if not issuer:
        return ""
    if not _is_origin(issuer, production=False):
        raise SettingsError(_MALFORMED_CLERK_ISSUER)
    if environment == "production" and (
        not issuer.startswith("https://") or _is_local(issuer)
    ):
        raise SettingsError(_INSECURE_CLERK_ISSUER)
    return issuer


def _clerk_parties(
    source: Mapping[str, str], environment: Environment
) -> tuple[str, ...]:
    """Read the ``azp`` allowlist: comma-separated exact origins.

    Raises:
        SettingsError: If an entry is not an exact origin.
    """
    raw = source.get(CLERK_PARTIES_VAR, "")
    parties = tuple(part.strip() for part in raw.split(",") if part.strip())
    production = environment == "production"
    if not all(_is_origin(party, production=production) for party in parties):
        raise SettingsError(_MALFORMED_CLERK_PARTY)
    return parties


def _clerk(source: Mapping[str, str], environment: Environment) -> ClerkSettings | None:
    """Read the Clerk settings; ``None`` when no Clerk issuer is configured.

    Raises:
        SettingsError: If the configuration is incomplete or unsafe, or
            production has none.
    """
    issuer = _clerk_issuer(source, environment)
    parties = _clerk_parties(source, environment)
    if not issuer:
        if parties:
            raise SettingsError(_CLERK_PARTIES_WITHOUT_ISSUER)
        if environment == "production":
            raise SettingsError(_MISSING_CLERK)
        return None
    if not parties:
        raise SettingsError(_CLERK_ISSUER_WITHOUT_PARTIES)
    feature = source.get(CLERK_FEATURE_VAR) or DEFAULT_CLERK_REQUIRED_FEATURE
    if not _FEATURE_SLUG.fullmatch(feature):
        raise SettingsError(_MALFORMED_CLERK_FEATURE)
    return ClerkSettings(
        issuer=issuer, authorized_parties=parties, required_feature=feature
    )


def _app_origin(
    source: Mapping[str, str], environment: Environment, clerk: ClerkSettings | None
) -> str | None:
    """Read the app's origin; ``None`` when unset outside production.

    Raises:
        SettingsError: If it is missing in production, is not exactly one
            origin (https on another machine in production), or is not an
            authorized party of the configured issuer.
    """
    origin = source.get(APP_ORIGIN_VAR, "").strip().rstrip("/")
    production = environment == "production"
    if not origin:
        if production:
            raise SettingsError(_MISSING_APP_ORIGIN)
        return None
    if not _is_origin(origin, production=production) or (
        production and _is_local(origin)
    ):
        raise SettingsError(_MALFORMED_APP_ORIGIN)
    if clerk is not None and origin not in clerk.authorized_parties:
        raise SettingsError(_APP_ORIGIN_NOT_A_PARTY)
    return origin


def load_settings(env: Mapping[str, str] | None = None) -> Settings:
    """Build settings from environment variables.

    Args:
        env: Variables to read; defaults to the process environment.

    Returns:
        Validated settings.

    Raises:
        SettingsError: If the environment name is unknown, or production is
            missing a database URL, points at a local database, does not
            require an encrypted connection, or has no Creekmasons issuer
            or app origin; or the Clerk issuer or app origin settings are
            incomplete or unsafe.
    """
    source = os.environ if env is None else env
    environment = read_environment(source)
    database_url = source.get(DATABASE_URL_VAR, "")
    if environment == "production":
        if not database_url:
            raise SettingsError(_MISSING_DATABASE_URL)
        check_production_database_url(database_url, DATABASE_URL_VAR)
    clerk = _clerk(source, environment)
    return Settings(
        environment=environment,
        database_url=database_url or DEV_DATABASE_URL,
        clerk=clerk,
        app_origin=_app_origin(source, environment, clerk),
    )
