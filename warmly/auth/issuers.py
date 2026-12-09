"""Send each access token to the verifier for the issuer it names (ADR-0018).

The API trusts two issuers: Supabase Auth, for Warmly's own accounts, and the
Creekmasons Clerk instance. Which one a token claims is read from its
unverified ``iss`` only to choose a verifier. That verifier then checks the
signature against its own issuer's keys and the exact issuer, so a token that
names one issuer but was signed by the other is refused.
"""

from collections.abc import Mapping

import jwt
from jwt.exceptions import PyJWTError

from warmly.auth.verifier import (
    MAX_TOKEN_LENGTH,
    AccessTokenVerifier,
    Owner,
    invalid_token,
)


class IssuerVerifiers:
    """One verifier per trusted issuer, chosen by the token's ``iss``."""

    def __init__(self, verifiers: Mapping[str, AccessTokenVerifier]) -> None:
        """Create the router.

        Args:
            verifiers: Each trusted issuer, exactly as its tokens spell it,
                and the verifier for its tokens.
        """
        self._verifiers = dict(verifiers)

    async def verify(self, token: str) -> Owner:
        """Verify a token with the verifier for the issuer it names.

        Args:
            token: The compact JWT from the ``Authorization`` header.

        Returns:
            The owner the chosen verifier names.

        Raises:
            AuthenticationError: If the token is unreadable, names no trusted
                issuer, or its issuer's verifier refuses it.
            KeysUnavailableError: If that issuer's keys cannot be fetched.
        """
        if len(token) > MAX_TOKEN_LENGTH:
            raise invalid_token()
        try:
            # Read only to choose a verifier, which checks the signature.
            unverified = jwt.decode(token, options={"verify_signature": False})
        except PyJWTError:
            raise invalid_token() from None
        issuer = unverified.get("iss")
        verifier = self._verifiers.get(issuer) if isinstance(issuer, str) else None
        if verifier is None:
            raise invalid_token()
        return await verifier.verify(token)
