"""Verify a Creekmasons (Clerk) session token and name its owner.

Creekmasons is the shared account for the apps in the Workshop. Its identity
provider is a Clerk instance, and that instance's session tokens are the only
ones the API accepts (ADR-0018, ADR-0019). Every check fails closed, and a
refused token gets the same short code as any other refused token.

The checks follow Clerk's session-token reference and its guide to verifying
a token by hand, and add three of Warmly's own: the authorized party must be
one this API was told about, an impersonation token is never accepted, and
the instance must vouch that the email address is verified.

Whether the account may use Warmly is read from the same verified token: a
feature of a paid Workshop plan (ADR-0018), or access the Workshop's owner
granted without payment (ADR-0021).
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
# The custom claim holding what the Workshop's owner set on the account. The
# instance builds it from ``{{user.public_metadata.workshop}}``, which no
# browser can write (ADR-0021).
_WORKSHOP_CLAIM = "workshop"
# In it, the list of apps the owner lets the account use without a plan.
_GRANTS = "grants"
# A grant of every Workshop app. It can never be mistaken for one app: a
# feature slug cannot hold ``*`` (``warmly.config``).
_EVERY_APP = "*"


def clerk_owner_id(issuer: str, subject: str) -> UUID:
    """Derive the Warmly owner ID of a Creekmasons account.

    Owner IDs are UUIDs and a Clerk user ID is not, so the owner is a
    name-based UUID of the issuer and the subject (ADR-0018). It never
    changes: a different ID would be a new, empty account.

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


def _grants(claims: dict[str, object]) -> frozenset[str]:
    """Read the apps the owner granted from ``workshop.grants``.

    The owner writes it as an object holding a list of app names. Any other
    shape, and a list holding anything that is not a string, is treated as
    no grants at all.
    """
    workshop = claims.get(_WORKSHOP_CLAIM)
    if not isinstance(workshop, dict):
        return frozenset()
    listed = workshop.get(_GRANTS)
    if not isinstance(listed, list):
        return frozenset()
    if not all(isinstance(app, str) for app in listed):
        return frozenset()
    return frozenset(listed)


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
            required_feature: The feature slug that stands for Warmly. A
                paid plan lists it in the token as ``u:<slug>``; a grant
                from the owner names it bare.
            keys: The instance's verification keys.
        """
        self._issuer = issuer
        self._parties = frozenset(authorized_parties)
        self._plan_feature = _USER_SCOPE + required_feature
        self._opening_grants = frozenset({required_feature, _EVERY_APP})
        self._keys = keys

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

    def _may_use(self, claims: dict[str, object]) -> bool:
        """Say whether the account paid for Warmly or was granted it.

        A grant only ever adds access: an unreadable ``workshop`` claim
        takes nothing from an account whose plan includes Warmly.

        Returns:
            Whether the routes that need the plan are open to the account.
        """
        if self._plan_feature in _features(claims):
            return True
        return not self._opening_grants.isdisjoint(_grants(claims))

    async def verify(self, token: str) -> Owner:
        """Verify a session token and return the account it belongs to.

        Args:
            token: The compact JWT from the ``Authorization`` header.

        Returns:
            The owner, when the first factor was verified, and whether the
            account may use Warmly: its plan includes it, or the Workshop's
            owner granted it.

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
            may_use=self._may_use(claims),
        )
