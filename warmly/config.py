"""Typed settings read from the environment.

Development has safe local defaults so the API starts with no configuration.
Production has none: a missing value, or a development default, stops the
process at startup instead of running with the wrong database (PRD §8).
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

# The auth service of the Supabase local stack (`supabase start`).
DEV_AUTH_ISSUER = "http://127.0.0.1:54321/auth/v1"
# The audience the auth provider puts in every signed-in user's token.
DEFAULT_AUTH_AUDIENCE = "authenticated"
_JWKS_PATH = "/.well-known/jwks.json"

ENV_VAR = "WARMLY_ENV"
DATABASE_URL_VAR = "WARMLY_DATABASE_URL"
AUTH_ISSUER_VAR = "WARMLY_AUTH_ISSUER"
AUTH_AUDIENCE_VAR = "WARMLY_AUTH_AUDIENCE"
CLERK_ISSUER_VAR = "WARMLY_CLERK_ISSUER"
CLERK_PARTIES_VAR = "WARMLY_CLERK_AUTHORIZED_PARTIES"
CLERK_FEATURE_VAR = "WARMLY_CLERK_REQUIRED_FEATURE"

# The Clerk Billing feature a Creekmasons account needs to use Warmly
# (ADR-0018). A session token lists it in ``fea`` as ``u:warmly``.
DEFAULT_CLERK_REQUIRED_FEATURE = "warmly"
# A feature slug: no scope prefix, no separator, nothing to pattern-match.
_FEATURE_SLUG = re.compile(r"[A-Za-z0-9_-]{1,64}")

_UNKNOWN_ENVIRONMENT = "WARMLY_ENV must be one of: development, test, production"
_MISSING_DATABASE_URL = "WARMLY_DATABASE_URL is required in production"
_UNENCRYPTED_DATABASE_IN_PRODUCTION = (
    "WARMLY_DATABASE_URL must set sslmode to require, verify-ca or verify-full "
    "in production"
)
# libpq sslmode values that guarantee an encrypted connection. The weaker
# modes (prefer, allow, disable) can all end up in plain text.
_ENCRYPTED_SSL_MODES = frozenset({"require", "verify-ca", "verify-full"})
_LOCAL_DATABASE_IN_PRODUCTION = (
    "WARMLY_DATABASE_URL must not point at a local database in production"
)


_MISSING_AUTH_ISSUER = "WARMLY_AUTH_ISSUER is required in production"
_INSECURE_AUTH_ISSUER = (
    "WARMLY_AUTH_ISSUER must be an https URL that is not on this machine in production"
)
_MALFORMED_AUTH_ISSUER = (
    "WARMLY_AUTH_ISSUER must be an http(s) URL with a host and no query or fragment"
)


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
_SAME_ISSUER = "WARMLY_CLERK_ISSUER must differ from WARMLY_AUTH_ISSUER"


class SettingsError(ValueError):
    """Raised when the environment does not describe a safe configuration."""


@dataclass(frozen=True)
class ClerkSettings:
    """The Creekmasons (Clerk) issuer the API also trusts (ADR-0018)."""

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
    # The exact `iss` an access token must carry, with no trailing slash.
    auth_issuer: str = DEV_AUTH_ISSUER
    # The `aud` an access token must include.
    auth_audience: str = DEFAULT_AUTH_AUDIENCE
    # The second issuer, or ``None``: then no Clerk token is accepted.
    clerk: ClerkSettings | None = None

    @property
    def auth_jwks_url(self) -> str:
        """Where the auth provider publishes its token-signing public keys."""
        return self.auth_issuer + _JWKS_PATH


def _environment(env: Mapping[str, str]) -> Environment:
    """Read and validate the environment name."""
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


def _auth_issuer(source: Mapping[str, str], environment: Environment) -> str:
    """Read and validate the token issuer.

    Raises:
        SettingsError: If it is malformed, or production has none or one that
            is not HTTPS on another machine.
    """
    issuer = source.get(AUTH_ISSUER_VAR, "").rstrip("/")
    production = environment == "production"
    if not issuer:
        if production:
            raise SettingsError(_MISSING_AUTH_ISSUER)
        return DEV_AUTH_ISSUER
    parts = urlsplit(issuer)
    if (
        parts.scheme not in {"http", "https"}
        or not parts.hostname
        or parts.query
        or parts.fragment
    ):
        raise SettingsError(_MALFORMED_AUTH_ISSUER)
    if production and (parts.scheme != "https" or _is_local(issuer)):
        raise SettingsError(_INSECURE_AUTH_ISSUER)
    return issuer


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


def _clerk(
    source: Mapping[str, str], environment: Environment, auth_issuer: str
) -> ClerkSettings | None:
    """Read the Clerk settings; ``None`` when no Clerk issuer is configured.

    Raises:
        SettingsError: If the configuration is incomplete or unsafe.
    """
    issuer = _clerk_issuer(source, environment)
    parties = _clerk_parties(source, environment)
    if not issuer:
        if parties:
            raise SettingsError(_CLERK_PARTIES_WITHOUT_ISSUER)
        return None
    if not parties:
        raise SettingsError(_CLERK_ISSUER_WITHOUT_PARTIES)
    if issuer == auth_issuer:
        raise SettingsError(_SAME_ISSUER)
    feature = source.get(CLERK_FEATURE_VAR) or DEFAULT_CLERK_REQUIRED_FEATURE
    if not _FEATURE_SLUG.fullmatch(feature):
        raise SettingsError(_MALFORMED_CLERK_FEATURE)
    return ClerkSettings(
        issuer=issuer, authorized_parties=parties, required_feature=feature
    )


def load_settings(env: Mapping[str, str] | None = None) -> Settings:
    """Build settings from environment variables.

    Args:
        env: Variables to read; defaults to the process environment.

    Returns:
        Validated settings.

    Raises:
        SettingsError: If the environment name is unknown, or production is
            missing a database URL, points at a local database, does not
            require an encrypted connection, or has no safe token issuer;
            or the Clerk issuer settings are incomplete or unsafe.
    """
    source = os.environ if env is None else env
    environment = _environment(source)
    database_url = source.get(DATABASE_URL_VAR, "")
    if environment == "production":
        if not database_url:
            raise SettingsError(_MISSING_DATABASE_URL)
        if _is_local(database_url):
            raise SettingsError(_LOCAL_DATABASE_IN_PRODUCTION)
        if not _requires_tls(database_url):
            raise SettingsError(_UNENCRYPTED_DATABASE_IN_PRODUCTION)
    auth_issuer = _auth_issuer(source, environment)
    return Settings(
        environment=environment,
        database_url=database_url or DEV_DATABASE_URL,
        auth_issuer=auth_issuer,
        auth_audience=source.get(AUTH_AUDIENCE_VAR) or DEFAULT_AUTH_AUDIENCE,
        clerk=_clerk(source, environment, auth_issuer),
    )
