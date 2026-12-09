"""Two issuers, each judged only by its own rules and keys (ADR-0018).

PRD §8, SEC-006. The token's unverified ``iss`` only chooses which verifier
runs; that verifier then checks the signature with its own issuer's keys and
the exact issuer, so naming the other issuer gains nothing.
"""

import json
from uuid import UUID

import jwt
import pytest

from tests.auth.tokens import (
    AUDIENCE,
    CLERK_FEATURE,
    CLERK_ISSUER,
    CLERK_PARTY,
    CLERK_USER_ID,
    ISSUER,
    OWNER_ID,
    Signer,
    clerk_signer,
)
from warmly.auth.clerk import ClerkTokenVerifier, clerk_owner_id
from warmly.auth.issuers import IssuerVerifiers
from warmly.auth.keys import StaticKeySource
from warmly.auth.verifier import MAX_TOKEN_LENGTH, AuthenticationError, TokenVerifier

pytestmark = pytest.mark.asyncio

SUPABASE = Signer()
CLERK = clerk_signer()


@pytest.fixture
def verifiers() -> IssuerVerifiers:
    """Return a router trusting one Supabase project and one Clerk instance."""
    return IssuerVerifiers(
        {
            ISSUER: TokenVerifier(
                issuer=ISSUER,
                audience=AUDIENCE,
                keys=StaticKeySource([SUPABASE.jwk()]),
            ),
            CLERK_ISSUER: ClerkTokenVerifier(
                issuer=CLERK_ISSUER,
                authorized_parties=(CLERK_PARTY,),
                required_feature=CLERK_FEATURE,
                keys=StaticKeySource([CLERK.jwk()]),
            ),
        }
    )


async def _code(verifiers: IssuerVerifiers, token: str) -> str:
    """Return the failure code for a token that must be refused."""
    with pytest.raises(AuthenticationError) as raised:
        await verifiers.verify(token)
    return raised.value.code


async def test_a_supabase_token_goes_to_the_supabase_rules(
    verifiers: IssuerVerifiers,
) -> None:
    """Warmly's own accounts keep their UUID owner and are never gated."""
    owner = await verifiers.verify(SUPABASE.token())

    assert owner.id == UUID(OWNER_ID)
    assert owner.has_plan is True


async def test_a_clerk_token_goes_to_the_clerk_rules(
    verifiers: IssuerVerifiers,
) -> None:
    """A Creekmasons account gets its derived owner."""
    owner = await verifiers.verify(CLERK.token())

    assert owner.id == clerk_owner_id(CLERK_ISSUER, CLERK_USER_ID)


async def test_a_clerk_token_without_the_plan_still_identifies_the_person(
    verifiers: IssuerVerifiers,
) -> None:
    """The plan is the routes' business; the verifier only reports it."""
    owner = await verifiers.verify(CLERK.token(fea="u:other"))

    assert owner.has_plan is False


async def test_a_clerk_signed_token_naming_the_supabase_issuer_is_refused(
    verifiers: IssuerVerifiers,
) -> None:
    """Claiming the other issuer sends a token to keys that did not sign it.

    AC-05: no account can be reached by naming another issuer.
    """
    token = CLERK.token(iss=ISSUER, aud=AUDIENCE, role="authenticated")

    assert await _code(verifiers, token) == "auth.invalid_token"


async def test_a_supabase_signed_token_naming_the_clerk_issuer_is_refused(
    verifiers: IssuerVerifiers,
) -> None:
    """And the same the other way round, even with Clerk's claims."""
    token = SUPABASE.token(**CLERK.claims(0) | {"iss": CLERK_ISSUER}, aud=None)

    assert await _code(verifiers, token) == "auth.invalid_token"


@pytest.mark.parametrize(
    "issuer",
    ["https://unknown.example.test", ISSUER + "/", CLERK_ISSUER.upper(), ""],
)
async def test_an_unknown_issuer_is_refused(
    verifiers: IssuerVerifiers, issuer: object
) -> None:
    """An issuer that is not configured is never tried against any key."""
    assert await _code(verifiers, CLERK.token(iss=issuer)) == "auth.invalid_token"


@pytest.mark.parametrize("issuer", [7, None, [CLERK_ISSUER]])
async def test_an_issuer_that_is_not_a_string_is_refused(
    verifiers: IssuerVerifiers, issuer: object
) -> None:
    """Only a string can name an issuer."""
    payload = json.dumps(CLERK.claims(0) | {"iss": issuer}).encode()
    token = jwt.api_jws.encode(
        payload, CLERK.private_key, algorithm="RS256", headers={"kid": CLERK.key_id}
    )

    assert await _code(verifiers, token) == "auth.invalid_token"


async def test_a_token_without_an_issuer_is_refused(verifiers: IssuerVerifiers) -> None:
    """There is no default issuer."""
    token = jwt.encode({"sub": OWNER_ID}, CLERK.private_key, algorithm="RS256")

    assert await _code(verifiers, token) == "auth.invalid_token"


@pytest.mark.parametrize(
    "token", ["", "garbage", "a.b.c", "a" * (MAX_TOKEN_LENGTH + 1)]
)
async def test_garbage_is_refused_before_any_verifier(
    verifiers: IssuerVerifiers, token: str
) -> None:
    """Unreadable or oversized input is an invalid token."""
    assert await _code(verifiers, token) == "auth.invalid_token"
