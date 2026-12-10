"""Two issuers, each judged only by its own rules and keys (ADR-0018).

PRD §8, SEC-006. No claim is read before a signature is checked. The key ID
in the token's header chooses the issuer whose keys include it; that
issuer's verifier then checks the signature with that key and the exact
issuer, so naming the other issuer gains nothing. A key ID both issuers
publish, or neither, is refused.
"""

import json
from uuid import UUID

import jwt
import pytest
from jwt import PyJWK
from jwt.utils import base64url_encode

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
from warmly.auth.keys import KeySource, KeysUnavailableError, StaticKeySource
from warmly.auth.verifier import MAX_TOKEN_LENGTH, AuthenticationError, TokenVerifier

pytestmark = pytest.mark.asyncio

SUPABASE = Signer()
CLERK = clerk_signer()


class _Unavailable:
    """A key source whose provider cannot be reached."""

    async def key_for(self, key_id: str) -> PyJWK | None:
        """Fail as a key source does when it cannot tell."""
        raise KeysUnavailableError


class _Recording:
    """A key source that records every key ID it is asked about."""

    def __init__(self, keys: KeySource) -> None:
        """Wrap a key source."""
        self.asked: list[str] = []
        self._keys = keys

    async def key_for(self, key_id: str) -> PyJWK | None:
        """Record the question, then answer it."""
        self.asked.append(key_id)
        return await self._keys.key_for(key_id)


def _router(
    supabase_keys: KeySource | None = None, clerk_keys: KeySource | None = None
) -> IssuerVerifiers:
    """Return a router trusting one Supabase project and one Clerk instance."""
    return IssuerVerifiers(
        [
            TokenVerifier(
                issuer=ISSUER,
                audience=AUDIENCE,
                keys=supabase_keys or StaticKeySource([SUPABASE.jwk()]),
            ),
            ClerkTokenVerifier(
                issuer=CLERK_ISSUER,
                authorized_parties=(CLERK_PARTY,),
                required_feature=CLERK_FEATURE,
                keys=clerk_keys or StaticKeySource([CLERK.jwk()]),
            ),
        ]
    )


@pytest.fixture
def verifiers() -> IssuerVerifiers:
    """Return a router trusting one Supabase project and one Clerk instance."""
    return _router()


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
    assert owner.has_plan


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

    assert not owner.has_plan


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
    """A trusted key does not make an issuer that is not configured trusted."""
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
    token = jwt.encode(
        {"sub": OWNER_ID},
        CLERK.private_key,
        algorithm="RS256",
        headers={"kid": CLERK.key_id},
    )

    assert await _code(verifiers, token) == "auth.invalid_token"


@pytest.mark.parametrize(
    "token", ["", "garbage", "a.b.c", "a" * (MAX_TOKEN_LENGTH + 1)]
)
async def test_garbage_is_refused_before_any_verifier(
    verifiers: IssuerVerifiers, token: str
) -> None:
    """Unreadable or oversized input is an invalid token."""
    assert await _code(verifiers, token) == "auth.invalid_token"


async def test_a_key_id_both_issuers_publish_is_refused() -> None:
    """Neither issuer is guessed at when both claim the key ID.

    The token is a valid Supabase token, but the Clerk instance publishes a
    key with the same ID, so which issuer signed it cannot be told from the
    header alone.
    """
    impostor = Signer(key_id=SUPABASE.key_id, algorithm="RS256")
    router = _router(clerk_keys=StaticKeySource([CLERK.jwk(), impostor.jwk()]))

    assert await _code(router, SUPABASE.token()) == "auth.invalid_token"


async def test_a_key_id_neither_issuer_publishes_is_refused(
    verifiers: IssuerVerifiers,
) -> None:
    """A token signed with a key nobody trusts reaches no verifier."""
    stranger = Signer(key_id="unknown-key")

    assert await _code(verifiers, stranger.token()) == "auth.invalid_token"


@pytest.mark.parametrize(
    "headers",
    [{}, {"kid": None}, {"kid": 7}, {"kid": ["test-key-1"]}],
    ids=["no key ID", "a null", "a number", "a list"],
)
async def test_a_header_without_a_usable_key_id_is_refused_unlooked_up(
    headers: dict[str, object],
) -> None:
    """Without a string key ID no key store is asked anything."""
    supabase = _Recording(StaticKeySource([SUPABASE.jwk()]))
    clerk = _Recording(StaticKeySource([CLERK.jwk()]))
    router = _router(supabase_keys=supabase, clerk_keys=clerk)
    # The library will not sign such a header, so it is swapped into a
    # signed token; the signature no longer matters, as nothing gets that far.
    header = json.dumps({"alg": "ES256", "typ": "JWT"} | headers).encode()
    _, payload, signature = SUPABASE.token().split(".")
    token = ".".join([base64url_encode(header).decode(), payload, signature])

    assert await _code(router, token) == "auth.invalid_token"
    assert supabase.asked == clerk.asked == []


async def test_a_symmetric_algorithm_is_refused_unlooked_up() -> None:
    """A shared-secret token is refused before any key is looked up."""
    supabase = _Recording(StaticKeySource([SUPABASE.jwk()]))
    clerk = _Recording(StaticKeySource([CLERK.jwk()]))
    router = _router(supabase_keys=supabase, clerk_keys=clerk)
    token = jwt.encode(
        SUPABASE.claims(0),
        "a-shared-secret-long-enough-for-hs256-ok",
        algorithm="HS256",
        headers={"kid": SUPABASE.key_id},
    )

    assert await _code(router, token) == "auth.invalid_token"
    assert supabase.asked == clerk.asked == []


async def test_the_issuer_claim_does_not_choose_the_keys() -> None:
    """A Supabase-signed token naming Clerk is checked against Supabase's key.

    Only Supabase's key store is the one whose key verifies the token, and
    the token is refused there for naming the wrong issuer.
    """
    supabase = _Recording(StaticKeySource([SUPABASE.jwk()]))
    router = _router(supabase_keys=supabase)
    token = SUPABASE.token(iss=CLERK_ISSUER)

    assert await _code(router, token) == "auth.invalid_token"
    assert SUPABASE.key_id in supabase.asked


async def test_an_outage_at_one_issuer_does_not_stop_the_other() -> None:
    """Clerk's keys being unreachable does not refuse a Supabase token."""
    owner = await _router(clerk_keys=_Unavailable()).verify(SUPABASE.token())

    assert owner.id == UUID(OWNER_ID)


async def test_an_outage_at_supabase_does_not_stop_clerk() -> None:
    """And the same the other way round."""
    owner = await _router(supabase_keys=_Unavailable()).verify(CLERK.token())

    assert owner.id == clerk_owner_id(CLERK_ISSUER, CLERK_USER_ID)


@pytest.mark.parametrize("signer", [CLERK, Signer(key_id="unknown-key")])
async def test_an_unknown_key_during_an_outage_is_reported_unavailable(
    signer: Signer,
) -> None:
    """When the only issuer that might hold the key cannot answer, say so.

    "Not published" cannot be told from an issuer whose keys could not be
    fetched, so the caller is told the keys are unavailable, as before.
    """
    with pytest.raises(KeysUnavailableError):
        await _router(clerk_keys=_Unavailable()).verify(signer.token())
