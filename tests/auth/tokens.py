"""Sign Creekmasons (Clerk) session tokens with a locally generated key pair.

No test contacts a real auth provider. The verifier under test is given the
public half of a key made here, exactly as the Clerk instance would publish
it. Tokens have the claims Clerk's session-token reference describes
(ADR-0018), and every account is a Creekmasons account (ADR-0019).
"""

import json
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import jwt
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from jwt.algorithms import ECAlgorithm, RSAAlgorithm

from warmly.auth.clerk import ClerkTokenVerifier, clerk_owner_id
from warmly.auth.keys import StaticKeySource

# A Clerk instance's Frontend API origin, the app's origin and two users, all
# made up. A Clerk user ID is not a UUID; the API derives the owner from it.
ISSUER = "https://clerk.example.test"
PARTY = "https://warmly.example.test"
SUBJECT = "user_2TestUserAbc123"
OTHER_SUBJECT = "user_2TestUserXyz789"
KEY_ID = "ins_test_key_1"
FEATURE = "warmly"

# The owners the API names for the two users.
OWNER_ID = str(clerk_owner_id(ISSUER, SUBJECT))
OTHER_OWNER_ID = str(clerk_owner_id(ISSUER, OTHER_SUBJECT))

_REMOVE = object()


def clerk_claims(now: int) -> dict[str, Any]:
    """Return the claims of a Clerk v2 session token issued at ``now``.

    The default claims are those in Clerk's session-token reference. The
    account holds the Warmly feature, its first factor was verified when the
    token was issued, and ``email_verified`` is the custom claim the
    instance adds from ``{{user.email_verified}}`` (ADR-0018).
    """
    return {
        "iss": ISSUER,
        "sub": SUBJECT,
        "azp": PARTY,
        "sid": "sess_test123",
        "jti": "test-jti-1",
        "iat": now,
        "nbf": now - 10,
        "exp": now + 60,
        "v": 2,
        "fva": [0, -1],
        "pla": "u:workshop",
        "fea": f"u:{FEATURE},u:other_app",
        "email_verified": True,
    }


@dataclass
class Signer:
    """A key pair that signs tokens and publishes its public half."""

    key_id: str = KEY_ID
    algorithm: str = "ES256"
    private_key: Any = field(default=None)
    # The claims every token has unless a test overrides them.
    claims: Callable[[int], dict[str, Any]] = clerk_claims

    def __post_init__(self) -> None:
        """Generate the key pair unless one was supplied."""
        if self.private_key is None:
            self.private_key = (
                ec.generate_private_key(ec.SECP256R1())
                if self.algorithm == "ES256"
                else rsa.generate_private_key(public_exponent=65537, key_size=2048)
            )

    def jwk(self) -> dict[str, Any]:
        """Return the public key as the provider would publish it."""
        public_key = self.private_key.public_key()
        encoded = (
            ECAlgorithm.to_jwk(public_key)
            if self.algorithm == "ES256"
            else RSAAlgorithm.to_jwk(public_key)
        )
        jwk: dict[str, Any] = json.loads(encoded)
        return jwk | {"kid": self.key_id, "alg": self.algorithm, "use": "sig"}

    def token(self, headers: dict[str, Any] | None = None, **claims: Any) -> str:
        """Sign a token. Keyword arguments override or, with REMOVE, drop claims.

        Args:
            headers: Extra or replacement JOSE header fields.
            **claims: Claim overrides.

        Returns:
            The compact JWT.
        """
        payload: dict[str, Any] = self.claims(int(time.time())) | claims
        payload = {k: v for k, v in payload.items() if v is not _REMOVE}
        return jwt.encode(
            payload,
            self.private_key,
            algorithm=self.algorithm,
            headers={"kid": self.key_id, **(headers or {})},
        )


def verifier(*signers: Signer) -> ClerkTokenVerifier:
    """Return the verifier the API would build, trusting these keys.

    Args:
        *signers: The key pairs the test Clerk instance publishes.

    Returns:
        A verifier for the test instance, its app origin and the feature.
    """
    return ClerkTokenVerifier(
        issuer=ISSUER,
        authorized_parties=(PARTY,),
        required_feature=FEATURE,
        keys=StaticKeySource([signer.jwk() for signer in signers]),
    )


REMOVE: Any = _REMOVE
