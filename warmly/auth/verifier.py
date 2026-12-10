"""Verify an access token and name its owner.

Every check fails closed. The reason a token was refused is never sent to the
caller in any more detail than a short, fixed code.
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
_SIGNED_IN_ROLE = "authenticated"
# `nbf` is honoured when present but not required: the provider does not
# always send it, and `iat` plus `exp` already bound the token's lifetime.
_REQUIRED_CLAIMS = ("exp", "iat", "iss", "aud", "sub")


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
    # When the person last proved their first factor (for Supabase Auth, the
    # password) for this session, in seconds since the epoch, or ``None`` if
    # the token does not say. Every issuer fills it the same way, so one
    # rule judges a recent sign-in (``warmly.api.devices``, ADR-0018).
    first_factor_at: int | None = None
    # Whether the account may use the routes that need a Workshop plan.
    # Only a Creekmasons (Clerk) account can lack one; Warmly's own accounts
    # are invite-only and never gated (ADR-0018).
    has_plan: bool = True


class AccessTokenVerifier(Protocol):
    """Anything that turns a bearer token into the request's owner."""

    async def verify(self, token: str) -> Owner:
        """Return the owner a token names, or raise ``AuthenticationError``."""


def invalid_token() -> AuthenticationError:
    """Build the one failure used for every unacceptable token."""
    return AuthenticationError(INVALID_TOKEN)


def _password_entered_at(claims: dict[str, object]) -> int | None:
    """Read when the password was last entered from the ``amr`` claim.

    The provider lists each sign-in method with the time it was used. Only
    that form counts: a bare list of method names carries no time, so it
    cannot show that the password was entered recently.

    Args:
        claims: The verified claims.

    Returns:
        The latest time a password was entered, or ``None``.
    """
    methods = claims.get("amr")
    if not isinstance(methods, list):
        return None
    times = [
        entry["timestamp"]
        for entry in methods
        if isinstance(entry, dict)
        and entry.get("method") == "password"
        and type(entry.get("timestamp")) is int
    ]
    return max(times, default=None)


def _email_is_verified(claims: dict[str, object]) -> bool:
    """Report whether the token says the account's email is confirmed.

    **This claim is not a control.** A signed-in user can edit their own
    ``user_metadata``, so the check only catches a misconfigured project. What
    enforces verification is the auth provider's "Confirm email" setting,
    which stops an unconfirmed account from getting a token at all. Keeping
    that setting on is a release-checklist item; see
    docs/release-checklist.md and docs/security/authentication.md.
    """
    metadata = claims.get("user_metadata")
    return isinstance(metadata, dict) and metadata.get("email_verified") is True


async def verified_claims(
    token: str,
    keys: KeySource,
    *,
    issuer: str,
    audience: str | None,
    required: Sequence[str],
) -> dict[str, object]:
    """Check a token's size, algorithm, key, signature and standard claims.

    Shared by every issuer, so none can skip a step: an asymmetric algorithm
    only, a key ID the issuer publishes, a valid signature, the exact issuer,
    the audience if one is expected (and none if not), and ``exp``, ``iat``
    and ``nbf`` with the same leeway.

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


class TokenVerifier:
    """Checks Supabase Auth access tokens from one issuer for one audience."""

    def __init__(self, *, issuer: str, audience: str, keys: KeySource) -> None:
        """Create the verifier.

        Args:
            issuer: The exact ``iss`` a token must carry.
            audience: The ``aud`` a token must include.
            keys: Where verification keys come from.
        """
        self._issuer = issuer
        self._audience = audience
        self._keys = keys

    @property
    def keys(self) -> KeySource:
        """Return the keys this verifier checks signatures with."""
        return self._keys

    async def verify(self, token: str) -> Owner:
        """Verify a token and return the account it belongs to.

        Args:
            token: The compact JWT from the ``Authorization`` header.

        Returns:
            The owner named by the token's subject.

        Raises:
            AuthenticationError: If the token is malformed, expired, signed by an
                unknown key, from another issuer or for another audience, is
                not for a signed-in user, or the email is not verified.
            KeysUnavailableError: If the signing keys cannot be fetched.
        """
        claims = await verified_claims(
            token,
            self._keys,
            issuer=self._issuer,
            audience=self._audience,
            required=_REQUIRED_CLAIMS,
        )
        if claims.get("role") != _SIGNED_IN_ROLE or claims.get("is_anonymous") is True:
            raise invalid_token()
        try:
            owner_id = UUID(str(claims["sub"]))
        except ValueError:
            raise invalid_token() from None
        if not _email_is_verified(claims):
            raise AuthenticationError(EMAIL_NOT_VERIFIED)
        return Owner(id=owner_id, first_factor_at=_password_entered_at(claims))
