"""Send each access token to the verifier of the issuer whose key signed it.

The API trusts two issuers (ADR-0018): Supabase Auth, for Warmly's own
accounts, and the Creekmasons Clerk instance. No claim is read before a
signature is checked. The issuer is chosen from the token's header alone:
its key ID must be published by exactly one trusted issuer, and that
issuer's verifier then checks the signature with that key, the exact
``iss`` and every other rule. A token naming one issuer but signed by the
other is refused by the verifier of the one that signed it.

A key ID that both issuers publish, or neither, is refused: the header
cannot say which issuer signed it, and no issuer is guessed at. When one
issuer's keys cannot be fetched and the other publishes the key ID, the
token goes to the other: its own verifier checks it in full, so the outage
of one issuer does not stop the other's accounts.
"""

from collections.abc import Sequence
from typing import Protocol

import jwt
from jwt.exceptions import PyJWTError

from warmly.auth.keys import ALLOWED_ALGORITHMS, KeySource, KeysUnavailableError
from warmly.auth.verifier import (
    MAX_TOKEN_LENGTH,
    AccessTokenVerifier,
    Owner,
    invalid_token,
)


class IssuerVerifier(AccessTokenVerifier, Protocol):
    """A verifier for one issuer, and the keys it verifies with."""

    @property
    def keys(self) -> KeySource:
        """Return the issuer's verification keys."""


def _key_id(token: str) -> str:
    """Read the key ID from a token's header, which carries no claims.

    Args:
        token: The compact JWT.

    Returns:
        The ``kid``.

    Raises:
        AuthenticationError: If the token is oversized or unreadable, names
            an algorithm the API does not accept, or has no string key ID.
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
    return key_id


class IssuerVerifiers:
    """One verifier per trusted issuer, chosen by the key that signed a token."""

    def __init__(self, verifiers: Sequence[IssuerVerifier]) -> None:
        """Create the router.

        Args:
            verifiers: One verifier for each trusted issuer, each holding
                that issuer's keys.
        """
        self._verifiers = tuple(verifiers)

    async def _publisher(self, key_id: str) -> IssuerVerifier:
        """Find the one trusted issuer that publishes a key ID.

        Every issuer is asked, under its key store's own caching and
        refresh limits, so a key ID published twice is never routed.

        Args:
            key_id: The ``kid`` from the token's header.

        Returns:
            The verifier of the only issuer that publishes it.

        Raises:
            AuthenticationError: If both issuers publish it, or neither does
                and every issuer could answer.
            KeysUnavailableError: If no issuer that answered publishes it and
                an issuer's keys could not be fetched.
        """
        publishers: list[IssuerVerifier] = []
        unavailable = False
        for verifier in self._verifiers:
            try:
                key = await verifier.keys.key_for(key_id)
            except KeysUnavailableError:
                unavailable = True
                continue
            if key is not None:
                publishers.append(verifier)
        if len(publishers) == 1:
            return publishers[0]
        if not publishers and unavailable:
            raise KeysUnavailableError
        raise invalid_token()

    async def verify(self, token: str) -> Owner:
        """Verify a token with the verifier of the issuer whose key signed it.

        Args:
            token: The compact JWT from the ``Authorization`` header.

        Returns:
            The owner the chosen verifier names.

        Raises:
            AuthenticationError: If the token is unreadable, its key ID is
                published by both trusted issuers or neither, or that
                issuer's verifier refuses it.
            KeysUnavailableError: If the keys that could verify it cannot be
                fetched.
        """
        verifier = await self._publisher(_key_id(token))
        return await verifier.verify(token)
