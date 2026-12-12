"""The checks every token passes first, and a verifier that trusts nothing.

PRD §8, SEC-006; AC-05. ``verified_claims`` is what the Creekmasons verifier
runs before it reads a claim; ``RefuseAllVerifier`` is what the API uses
when no issuer is configured (ADR-0019).
"""

import base64
import hashlib
import hmac
import json
import time
from typing import Any

import jwt
import pytest

from tests.auth.tokens import ISSUER, OTHER_SUBJECT, REMOVE, SUBJECT, Signer
from warmly.auth.keys import StaticKeySource
from warmly.auth.verifier import (
    LEEWAY_SECONDS,
    MAX_TOKEN_LENGTH,
    AuthenticationError,
    RefuseAllVerifier,
    verified_claims,
)

pytestmark = pytest.mark.asyncio

_REQUIRED = ("exp", "iat", "iss", "sub")


@pytest.fixture(scope="module")
def signer() -> Signer:
    """Return the key pair the checks trust."""
    return Signer()


async def _claims(
    signer: Signer, token: str, *, audience: str | None = None
) -> dict[str, object]:
    """Run the shared checks against ``signer``'s published key."""
    return await verified_claims(
        token,
        StaticKeySource([signer.jwk()]),
        issuer=ISSUER,
        audience=audience,
        required=_REQUIRED,
    )


async def _code(signer: Signer, token: str, *, audience: str | None = None) -> str:
    """Return the failure code for a token that must be refused."""
    with pytest.raises(AuthenticationError) as raised:
        await _claims(signer, token, audience=audience)
    return raised.value.code


async def test_a_valid_token_gives_its_claims(signer: Signer) -> None:
    """Only after every check are the claims handed back."""
    claims = await _claims(signer, signer.token())

    assert claims["sub"] == SUBJECT
    assert claims["iss"] == ISSUER


async def test_an_rs256_token_is_accepted() -> None:
    """Both asymmetric algorithms an issuer can use are supported."""
    signer = Signer(algorithm="RS256")

    assert (await _claims(signer, signer.token()))["sub"] == SUBJECT


async def test_an_expected_audience_may_be_one_of_a_list(signer: Signer) -> None:
    """``aud`` may be a list that includes the one expected."""
    token = signer.token(aud=["other", "warmly"])

    assert (await _claims(signer, token, audience="warmly"))["sub"] == SUBJECT


@pytest.mark.parametrize(
    "claims",
    [
        pytest.param({"exp": int(time.time()) - LEEWAY_SECONDS - 5}, id="expired"),
        pytest.param({"iss": "https://evil.example.test"}, id="wrong issuer"),
        pytest.param({"iss": ISSUER + "/"}, id="issuer with a trailing slash"),
        pytest.param({"exp": REMOVE}, id="no expiry"),
        pytest.param({"iat": REMOVE}, id="no issued-at"),
        pytest.param({"iss": REMOVE}, id="no issuer"),
        pytest.param({"sub": REMOVE}, id="no subject"),
        pytest.param({"aud": "warmly"}, id="an audience where none is expected"),
        pytest.param(
            {"iat": int(time.time()) + 3600, "nbf": int(time.time()) + 3600},
            id="not valid yet",
        ),
    ],
)
async def test_an_unacceptable_standard_claim_is_refused(
    signer: Signer, claims: dict[str, Any]
) -> None:
    """Each standard claim is checked, and all fail with the same code."""
    assert await _code(signer, signer.token(**claims)) == "auth.invalid_token"


@pytest.mark.parametrize(
    "audience",
    [
        pytest.param("service_role", id="another audience"),
        pytest.param([], id="an empty list"),
        pytest.param(REMOVE, id="none at all"),
    ],
)
async def test_an_expected_audience_must_be_there(
    signer: Signer, audience: Any
) -> None:
    """When an audience is expected, nothing else will do."""
    token = signer.token(aud=audience)

    assert await _code(signer, token, audience="warmly") == "auth.invalid_token"


async def test_a_token_within_the_clock_leeway_is_still_accepted(
    signer: Signer,
) -> None:
    """A few seconds of clock difference must not sign people out."""
    token = signer.token(exp=int(time.time()) - LEEWAY_SECONDS + 10)

    assert (await _claims(signer, token))["sub"] == SUBJECT


async def test_a_token_signed_by_another_key_is_refused(signer: Signer) -> None:
    """Reusing a trusted key ID does not make a foreign signature valid."""
    impostor = Signer()

    assert await _code(signer, impostor.token()) == "auth.invalid_token"


async def test_a_token_naming_an_unknown_key_is_refused(signer: Signer) -> None:
    """A key the issuer does not publish verifies nothing."""
    stranger = Signer(key_id="unknown-key")

    assert await _code(signer, stranger.token()) == "auth.invalid_token"


async def test_a_token_without_a_key_id_is_refused(signer: Signer) -> None:
    """The checks never guess which key to try."""
    token = jwt.encode(
        {"sub": SUBJECT}, signer.private_key, algorithm="ES256", headers={}
    )

    assert await _code(signer, token) == "auth.invalid_token"


def _b64(data: dict[str, Any]) -> str:
    """Encode a JSON object as an unpadded base64url segment."""
    raw = json.dumps(data).encode()
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


async def test_a_tampered_payload_is_refused(signer: Signer) -> None:
    """Changing the subject after signing breaks the signature (AC-05)."""
    header, payload, signature = signer.token().split(".")
    padded = payload + "=" * (-len(payload) % 4)
    claims = json.loads(base64.urlsafe_b64decode(padded))
    claims["sub"] = OTHER_SUBJECT

    forged = f"{header}.{_b64(claims)}.{signature}"

    assert await _code(signer, forged) == "auth.invalid_token"


async def test_an_unsigned_token_is_refused(signer: Signer) -> None:
    """``alg: none`` is never accepted, even with a trusted key ID."""
    header = _b64({"alg": "none", "typ": "JWT", "kid": signer.key_id})
    payload = _b64({"sub": SUBJECT, "iss": ISSUER})

    assert await _code(signer, f"{header}.{payload}.") == "auth.invalid_token"


async def test_a_token_signed_with_the_public_key_as_a_secret_is_refused(
    signer: Signer,
) -> None:
    """The classic HS256 key-confusion attack fails: HS256 is not allowed."""
    # Built by hand: the JWT library refuses to make such a token itself.
    secret = json.dumps(signer.jwk()).encode()
    header = _b64({"alg": "HS256", "typ": "JWT", "kid": signer.key_id})
    payload = _b64({"sub": SUBJECT, "iss": ISSUER})
    mac = hmac.new(secret, f"{header}.{payload}".encode(), hashlib.sha256).digest()
    signature = base64.urlsafe_b64encode(mac).rstrip(b"=").decode()
    token = f"{header}.{payload}.{signature}"

    assert await _code(signer, token) == "auth.invalid_token"


@pytest.mark.parametrize(
    "token",
    ["", "not-a-token", "a.b", "a.b.c", "....", "é.é.é", " "],
)
async def test_garbage_is_refused(signer: Signer, token: str) -> None:
    """Malformed input never raises anything but the fixed failure."""
    assert await _code(signer, token) == "auth.invalid_token"


async def test_an_oversized_token_is_refused_before_parsing(signer: Signer) -> None:
    """A huge header value cannot make the server do work."""
    token = signer.token(padding="x" * MAX_TOKEN_LENGTH)

    assert await _code(signer, token) == "auth.invalid_token"


async def test_a_failure_carries_only_its_code() -> None:
    """Nothing about the token is kept on the exception."""
    error = AuthenticationError("auth.invalid_token")

    assert str(error) == "auth.invalid_token"
    assert error.args == ("auth.invalid_token",)


@pytest.mark.parametrize(
    "token",
    [
        pytest.param(Signer().token(), id="a well-formed signed token"),
        pytest.param("", id="nothing"),
        pytest.param("not-a-token", id="garbage"),
    ],
)
async def test_with_no_issuer_every_token_is_refused(token: str) -> None:
    """Unconfigured, the API fails closed: no token names anyone (ADR-0019)."""
    with pytest.raises(AuthenticationError) as raised:
        await RefuseAllVerifier().verify(token)

    assert raised.value.code == "auth.invalid_token"
