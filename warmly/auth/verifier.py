"""What every access-token check shares, and the owner a token names.

The one issuer is the Creekmasons Clerk instance (``warmly.auth.clerk``,
ADR-0019). Every check fails closed. The reason a token was refused is never
sent to the caller in any more detail than a short, fixed code.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal, Protocol
from uuid import UUID

import jwt
from jwt.exceptions import PyJWTError

from warmly.auth.keys import ALLOWED_ALGORITHMS, KeySource

AuthErrorCode = Literal[
    "auth.missing_token", "auth.invalid_token", "auth.email_not_verified"
]

# Access tokens are about a kilobyte. Refuse anything far larger unparsed.
MAX_TOKEN_LENGTH = 8192
# Allowance for clock difference between the auth provider and this server.
LEEWAY_SECONDS = 30


MISSING_TOKEN: AuthErrorCode = "auth.missing_token"
INVALID_TOKEN: AuthErrorCode = "auth.invalid_token"
EMAIL_NOT_VERIFIED: AuthErrorCode = "auth.email_not_verified"


class AuthenticationError(Exception):
    """Raised when a request does not carry an acceptable token."""

    def __init__(self, code: AuthErrorCode) -> None:
        """Create the failure.

        Args:
            code: The stable code sent to the client.
        """
        super().__init__(code)
        self.code: AuthErrorCode = code


@dataclass(frozen=True)
class Owner:
    """The account a request acts for, taken from a verified token."""

    id: UUID
    # When the person last proved their first factor (for Creekmasons, from
    # the token's ``fva`` claim) for this session, in seconds since the
    # epoch, or ``None`` if the token does not say. One rule judges a recent
    # sign-in (``warmly.api.devices``, ADR-0018).
    first_factor_at: int | None = None
    # Whether the account may use the routes that need a Workshop plan. Every
    # account comes from Creekmasons, and the verifier sets this from the
    # verified token alone: the feature ``u:warmly`` of a paid plan
    # (ADR-0018, ADR-0019), or access the Workshop's owner granted (ADR-0021).
    has_plan: bool = True


class AccessTokenVerifier(Protocol):
    """Anything that turns a bearer token into the request's owner."""

    async def verify(self, token: str) -> Owner:
        """Return the owner a token names, or raise ``AuthenticationError``."""


def invalid_token() -> AuthenticationError:
    """Build the one failure used for every unacceptable token."""
    return AuthenticationError(INVALID_TOKEN)


async def verified_claims(
    token: str,
    keys: KeySource,
    *,
    issuer: str,
    audience: str | None,
    required: Sequence[str],
) -> dict[str, object]:
    """Check a token's size, algorithm, key, signature and standard claims.

    Every step a token must pass before any claim is read: an asymmetric
    algorithm only, a key ID the issuer publishes, a valid signature, the
    exact issuer, the audience if one is expected (and none if not), and
    ``exp``, ``iat`` and ``nbf`` with the same leeway.

    Args:
        token: The compact JWT.
        keys: Where the issuer's verification keys come from.
        issuer: The exact ``iss`` the token must carry.
        audience: The ``aud`` it must include, or ``None`` if it must have none.
        required: Claims that must be present.

    Returns:
        The verified claims.

    Raises:
        AuthenticationError: If anything about the token is unacceptable.
        KeysUnavailableError: If the signing keys cannot be fetched.
    """
    if len(token) > MAX_TOKEN_LENGTH:
        raise invalid_token()
    try:
        header = jwt.get_unverified_header(token)
    except PyJWTError:
        raise invalid_token() from None
    key_id = header.get("kid")
    if header.get("alg") not in ALLOWED_ALGORITHMS or not isinstance(key_id, str):
        raise invalid_token()
    key = await keys.key_for(key_id)
    if key is None:
        raise invalid_token()
    try:
        claims: dict[str, object] = jwt.decode(
            token,
            key=key,
            algorithms=list(ALLOWED_ALGORITHMS),
            audience=audience,
            issuer=issuer,
            leeway=LEEWAY_SECONDS,
            options={"require": list(required)},
        )
    except PyJWTError:
        raise invalid_token() from None
    return claims


class RefuseAllVerifier:
    """Refuses every token: the API's verifier when no issuer is configured.

    Development and test may run with no Creekmasons instance. The API then
    starts, and fails closed: nobody can sign in, and no token is read.
    """

    async def verify(self, token: str) -> Owner:
        """Refuse the token without reading it.

        Args:
            token: The compact JWT, ignored.

        Raises:
            AuthenticationError: Always, with the invalid-token code.
        """
        del token
        raise invalid_token()
