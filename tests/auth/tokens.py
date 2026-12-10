"""Sign access tokens with a locally generated key pair.

No test contacts a real auth provider. The verifier under test is given the
public half of a key made here, exactly as the provider would publish it.
Two shapes of token are made: Supabase Auth's (the default) and a Clerk
session token's (``clerk_signer``), as Clerk's documentation describes them.
"""

import json
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import jwt
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from jwt.algorithms import ECAlgorithm, RSAAlgorithm

ISSUER = "https://auth.example.test/auth/v1"
AUDIENCE = "authenticated"
OWNER_ID = "0a1b2c3d-0000-4000-8000-00000000000a"
OTHER_OWNER_ID = "0a1b2c3d-0000-4000-8000-00000000000b"
KEY_ID = "test-key-1"

# A Clerk instance's Frontend API origin, the app's origin and a user, all
# made up. A Clerk user ID is not a UUID; the API derives one (ADR-0018).
CLERK_ISSUER = "https://clerk.example.test"
CLERK_PARTY = "https://warmly.example.test"
CLERK_USER_ID = "user_2TestUserAbc123"
OTHER_CLERK_USER_ID = "user_2TestUserXyz789"
CLERK_KEY_ID = "ins_test_key_1"
CLERK_FEATURE = "warmly"

_REMOVE = object()


def supabase_claims(now: int) -> dict[str, Any]:
    """Return the claims of a Supabase Auth access token issued at ``now``."""
    return {
        "iss": ISSUER,
        "aud": AUDIENCE,
        "sub": OWNER_ID,
        "iat": now,
        "exp": now + 3600,
        "role": "authenticated",
        "aal": "aal1",
        # The password was entered when the token was issued.
        "amr": [{"method": "password", "timestamp": now}],
        "session_id": "5e55105e-0000-4000-8000-000000000001",
        "email": "person@example.test",
        "is_anonymous": False,
        "user_metadata": {"email_verified": True},
    }


def clerk_claims(now: int) -> dict[str, Any]:
    """Return the claims of a Clerk v2 session token issued at ``now``.

    The default claims are those in Clerk's session-token reference. The
    account holds the Warmly feature, its first factor was verified when the
    token was issued, and ``email_verified`` is the custom claim the
    instance adds from ``{{user.email_verified}}`` (ADR-0018).
    """
    return {
        "iss": CLERK_ISSUER,
        "sub": CLERK_USER_ID,
        "azp": CLERK_PARTY,
        "sid": "sess_test123",
        "jti": "test-jti-1",
        "iat": now,
        "nbf": now - 10,
        "exp": now + 60,
        "v": 2,
        "fva": [0, -1],
        "pla": "u:workshop",
        "fea": f"u:{CLERK_FEATURE},u:other_app",
        "email_verified": True,
    }


@dataclass
class Signer:
    """A key pair that signs tokens and publishes its public half."""

    key_id: str = KEY_ID
    algorithm: str = "ES256"
    private_key: Any = field(default=None)
    # The claims every token has unless a test overrides them.
    claims: Callable[[int], dict[str, Any]] = supabase_claims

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


def clerk_signer() -> Signer:
    """Return a key pair that signs Clerk-shaped session tokens (RS256)."""
    return Signer(key_id=CLERK_KEY_ID, algorithm="RS256", claims=clerk_claims)


REMOVE: Any = _REMOVE
