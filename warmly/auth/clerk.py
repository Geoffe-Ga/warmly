"""Verify a Creekmasons (Clerk) session token and name its owner (ADR-0018).

Creekmasons is the shared account for the apps in the Workshop. Its identity
provider is a Clerk instance; this module trusts that instance's session
tokens beside Supabase Auth's access tokens. Every check fails closed, and a
refused token gets the same short code as any other refused token.

The checks follow Clerk's session-token reference and its guide to verifying
a token by hand, and add three of Warmly's own: the authorized party must be
one this API was told about, an impersonation token is never accepted, and
the instance must vouch that the email address is verified.
"""

import re
from collections.abc import Sequence
from uuid import UUID, uuid5

from warmly.auth.keys import KeySource
from warmly.auth.verifier import (
    EMAIL_NOT_VERIFIED,
    AuthenticationError,
    Owner,
    invalid_token,
    verified_claims,
)

# The namespace of every Creekmasons owner ID. Changing it would give every
# Creekmasons account a new, empty Warmly account, so it never changes.
CLERK_OWNER_NAMESPACE = UUID("379d40df-3257-43cc-a894-9f7395b1f05e")
# The only session-token version this verifier knows the claims of.
SESSION_TOKEN_VERSION = 2
# A Clerk user ID: the documented ``user_`` prefix, then letters and digits.
_USER_ID = re.compile(r"user_[A-Za-z0-9]{1,64}")
# Session statuses that are not refused. Clerk documents ``pending`` (signed
# in, but a required step such as choosing an organization is unfinished);
# anything not known to be a finished sign-in is refused.
_ACCEPTED_STATUSES: frozenset[object] = frozenset({None, "active"})
# Clerk session tokens carry no audience, so none is expected and one present
# is refused. ``nbf`` is required: Clerk always sets it.
_REQUIRED_CLAIMS = ("exp", "iat", "nbf", "iss", "sub", "v", "azp")
_SECONDS_PER_MINUTE = 60
# ``fva`` holds two ages: the first factor's and the second factor's.
_FACTOR_AGES = 2
# The scope prefix of a feature granted to the user, not an organization.
_USER_SCOPE = "u:"


def clerk_owner_id(issuer: str, subject: str) -> UUID:
    """Derive the Warmly owner ID of a Creekmasons account.

    Owner IDs are UUIDs and a Clerk user ID is not, so the owner is a
    name-based UUID of the issuer and the subject. The same person signed in
    through Supabase Auth has a different, unrelated owner (ADR-0018).

    Args:
        issuer: The verified ``iss``.
        subject: The verified ``sub``.

    Returns:
        The owner ID.
    """
    return uuid5(CLERK_OWNER_NAMESPACE, f"{issuer}|{subject}")


def _first_factor_at(claims: dict[str, object], issued_at: int) -> int | None:
    """Turn ``fva`` (minutes since each factor) into a time, or ``None``.

    ``fva`` is a pair: minutes since the first factor and since the second
    were last verified, counted when the token was issued; ``-1`` means not
    verified. Anything else says nothing, and nothing is never "recent".

    Args:
        claims: The verified claims.
        issued_at: The token's ``iat``.

    Returns:
        When the first factor was verified, in seconds since the epoch.
    """
    ages = claims.get("fva")
    if not isinstance(ages, list) or len(ages) != _FACTOR_AGES:
        return None
    first = ages[0]
    if type(first) is not int or first < 0:
        return None
    return issued_at - first * _SECONDS_PER_MINUTE


def _features(claims: dict[str, object]) -> frozenset[str]:
    """Read the scope-prefixed feature list from ``fea``.

    Clerk documents it as one comma-separated string. Any other shape is
    treated as no features at all.
    """
    listed = claims.get("fea")
    if not isinstance(listed, str):
        return frozenset()
    return frozenset(part.strip() for part in listed.split(",") if part.strip())


class ClerkTokenVerifier:
    """Checks session tokens from one Clerk instance."""

    def __init__(
        self,
        *,
        issuer: str,
        authorized_parties: Sequence[str],
        required_feature: str,
        keys: KeySource,
    ) -> None:
        """Create the verifier.

        Args:
            issuer: The instance's Frontend API origin, the exact ``iss``.
            authorized_parties: The origins ``azp`` may name.
            required_feature: The feature slug that grants a Workshop plan
                for Warmly; the token must list ``u:<slug>``.
            keys: The instance's verification keys.
        """
        self._issuer = issuer
        self._parties = frozenset(authorized_parties)
        self._plan_feature = _USER_SCOPE + required_feature
        self._keys = keys

    @property
    def keys(self) -> KeySource:
        """Return the keys this verifier checks signatures with."""
        return self._keys

    def _check_session(self, claims: dict[str, object]) -> str:
        """Refuse anything but a finished, first-hand sign-in from a known origin.

        Returns:
            The subject.

        Raises:
            AuthenticationError: If the version, status, party, actor or
                subject is unacceptable.
        """
        version = claims.get("v")
        party = claims.get("azp")
        subject = claims.get("sub")
        if (
            type(version) is not int
            or version != SESSION_TOKEN_VERSION
            or claims.get("sts") not in _ACCEPTED_STATUSES
            or not isinstance(party, str)
            or party not in self._parties
            # Present only when someone is impersonating the user.
            or "act" in claims
            or not isinstance(subject, str)
            or not _USER_ID.fullmatch(subject)
        ):
            raise invalid_token()
        return subject

    async def verify(self, token: str) -> Owner:
        """Verify a session token and return the account it belongs to.

        Args:
            token: The compact JWT from the ``Authorization`` header.

        Returns:
            The owner, when the first factor was verified, and whether the
            account holds the feature that grants a Workshop plan for Warmly.

        Raises:
            AuthenticationError: If the token is unacceptable, or the
                instance does not vouch for a verified email address.
            KeysUnavailableError: If the signing keys cannot be fetched.
        """
        claims = await verified_claims(
            token,
            self._keys,
            issuer=self._issuer,
            audience=None,
            required=_REQUIRED_CLAIMS,
        )
        subject = self._check_session(claims)
        # A custom claim the instance adds from ``{{user.email_verified}}``.
        # Defence in depth: the control is the instance requiring a verified
        # address at sign-up (docs/security/authentication.md).
        if claims.get("email_verified") is not True:
            raise AuthenticationError(EMAIL_NOT_VERIFIED)
        issued_at = claims["iat"]
        return Owner(
            id=clerk_owner_id(self._issuer, subject),
            first_factor_at=(
                _first_factor_at(claims, issued_at) if type(issued_at) is int else None
            ),
            has_plan=self._plan_feature in _features(claims),
        )
