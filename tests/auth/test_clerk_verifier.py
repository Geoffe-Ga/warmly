"""Creekmasons (Clerk) session tokens are verified and fail closed (ADR-0018).

The Creekmasons Clerk instance is the API's only issuer (ADR-0019).

PRD §8, SEC-006. Every check here is one Clerk's session-token reference and
manual-verification guide describe, plus the ones Warmly adds: a known
authorized party, no impersonation and a verified email address.
"""

import json
import time
from pathlib import Path
from typing import Any

import jwt
import pytest

from tests.auth.tokens import (
    FEATURE,
    ISSUER,
    OTHER_SUBJECT,
    PARTY,
    REMOVE,
    SUBJECT,
    Signer,
)
from warmly.auth.clerk import ClerkTokenVerifier, clerk_owner_id
from warmly.auth.keys import StaticKeySource
from warmly.auth.verifier import (
    LEEWAY_SECONDS,
    MAX_TOKEN_LENGTH,
    AuthenticationError,
    Owner,
)

pytestmark = pytest.mark.asyncio


@pytest.fixture(scope="module")
def signer() -> Signer:
    """Return the key pair the verifier trusts."""
    return Signer(algorithm="RS256")


@pytest.fixture
def verifier(signer: Signer) -> ClerkTokenVerifier:
    """Return a verifier that trusts ``signer`` for the test origin."""
    return ClerkTokenVerifier(
        issuer=ISSUER,
        authorized_parties=(PARTY,),
        required_feature=FEATURE,
        keys=StaticKeySource([signer.jwk()]),
    )


async def _code(verifier: ClerkTokenVerifier, token: str) -> str:
    """Return the failure code for a token that must be refused."""
    with pytest.raises(AuthenticationError) as raised:
        await verifier.verify(token)
    return raised.value.code


async def test_a_valid_token_names_the_derived_owner(
    verifier: ClerkTokenVerifier, signer: Signer
) -> None:
    """The owner comes from the verified issuer and subject only."""
    owner = await verifier.verify(signer.token())

    assert owner.id == clerk_owner_id(ISSUER, SUBJECT)
    assert owner.may_use


async def test_another_user_is_another_owner(
    verifier: ClerkTokenVerifier, signer: Signer
) -> None:
    """Two Clerk users never share an account (AC-05)."""
    other = await verifier.verify(signer.token(sub=OTHER_SUBJECT))

    assert other.id == clerk_owner_id(ISSUER, OTHER_SUBJECT)
    assert other.id != clerk_owner_id(ISSUER, SUBJECT)


async def test_the_same_user_on_another_instance_is_another_owner(
    signer: Signer,
) -> None:
    """The issuer is part of the name, so instances never collide."""
    other_issuer = "https://clerk.other.example.test"
    verifier = ClerkTokenVerifier(
        issuer=other_issuer,
        authorized_parties=(PARTY,),
        required_feature=FEATURE,
        keys=StaticKeySource([signer.jwk()]),
    )

    owner = await verifier.verify(signer.token(iss=other_issuer))

    assert owner.id == clerk_owner_id(other_issuer, SUBJECT)
    assert owner.id != clerk_owner_id(ISSUER, SUBJECT)


@pytest.mark.parametrize(
    ("fea", "expected"),
    [
        (f"u:{FEATURE}", True),
        (f"u:other,u:{FEATURE}", True),
        (f"u:other, u:{FEATURE}", True),
        ("u:other", False),
        (f"o:{FEATURE}", False),
        (FEATURE, False),
        (f"u:{FEATURE}_extra", False),
        (f"u:{FEATURE.upper()}", False),
        ("", False),
        ([f"u:{FEATURE}"], False),
        (REMOVE, False),
    ],
)
async def test_the_plan_is_read_from_the_user_scoped_feature(
    verifier: ClerkTokenVerifier, signer: Signer, fea: Any, expected: bool
) -> None:
    """Only ``u:<feature>`` in the comma-separated ``fea`` claim counts.

    An organization's feature (``o:``) does not: Warmly accounts belong to one
    person. A token without the feature still identifies the person; the
    routes decide what they may do without it.
    """
    owner = await verifier.verify(signer.token(fea=fea))

    assert owner.may_use is expected


@pytest.mark.parametrize(
    ("workshop", "expected"),
    [
        pytest.param({"grants": [FEATURE]}, True, id="this app"),
        pytest.param({"grants": ["other", FEATURE]}, True, id="this app among others"),
        pytest.param({"grants": ["*"]}, True, id="every app"),
        pytest.param({"grants": ["other", "*"]}, True, id="every app among others"),
        pytest.param({"grants": [FEATURE], "admin": True}, True, id="with other keys"),
        pytest.param({"grants": ["other"]}, False, id="another app only"),
        pytest.param({"grants": []}, False, id="an empty list"),
        pytest.param({"grants": [f"u:{FEATURE}"]}, False, id="a scope prefix"),
        pytest.param({"grants": [FEATURE.upper()]}, False, id="another case"),
        pytest.param({"grants": [f"{FEATURE}_extra"]}, False, id="a longer name"),
        pytest.param({"grants": [f" {FEATURE}"]}, False, id="a padded name"),
        pytest.param({"grants": ["**"]}, False, id="not the one wildcard"),
        pytest.param({"grants": [f"{FEATURE[0]}*"]}, False, id="a pattern"),
        pytest.param({"grants": FEATURE}, False, id="a string, not a list"),
        pytest.param({"grants": "*"}, False, id="the wildcard as a string"),
        pytest.param({"grants": [FEATURE, 7]}, False, id="a list with a number"),
        pytest.param({"grants": [[FEATURE]]}, False, id="a list in the list"),
        pytest.param({"grants": {FEATURE: True}}, False, id="a mapping"),
        pytest.param({"grants": True}, False, id="true"),
        pytest.param({"grants": None}, False, id="null grants"),
        pytest.param({"admin": True}, False, id="an admin with no grants"),
        pytest.param({FEATURE: True}, False, id="the app as a key"),
        pytest.param([FEATURE], False, id="a list where the object belongs"),
        pytest.param(FEATURE, False, id="a string where the object belongs"),
        pytest.param("*", False, id="the wildcard where the object belongs"),
        pytest.param(True, False, id="true where the object belongs"),
        pytest.param(None, False, id="null: no Workshop metadata"),
        pytest.param(REMOVE, False, id="absent: the instance adds no claim"),
    ],
)
async def test_access_the_owner_granted_counts_as_the_plan(
    verifier: ClerkTokenVerifier, signer: Signer, workshop: Any, expected: bool
) -> None:
    """``workshop.grants`` naming this app, or ``*``, stands in for the plan.

    The Workshop's owner grants access without payment in the account's
    public metadata, which the instance copies into the ``workshop`` claim
    (ADR-0021). The names are compared exactly, and a claim of any other
    shape grants nothing.
    """
    owner = await verifier.verify(signer.token(fea="", workshop=workshop))

    assert owner.may_use is expected


@pytest.mark.parametrize(
    "workshop",
    [
        pytest.param({"grants": []}, id="no grants"),
        pytest.param({"grants": "garbage"}, id="unreadable grants"),
        pytest.param("garbage", id="an unreadable claim"),
        pytest.param(None, id="null"),
    ],
)
async def test_a_grant_never_takes_a_paid_plan_away(
    verifier: ClerkTokenVerifier, signer: Signer, workshop: Any
) -> None:
    """An account that pays keeps its plan whatever ``workshop`` holds."""
    owner = await verifier.verify(signer.token(workshop=workshop))

    assert owner.may_use


@pytest.mark.parametrize(
    ("claims", "code"),
    [
        pytest.param(
            {"email_verified": False}, "auth.email_not_verified", id="unverified"
        ),
        pytest.param(
            {"email_verified": REMOVE}, "auth.email_not_verified", id="no email claim"
        ),
        pytest.param(
            {"act": {"sub": "user_admin"}}, "auth.invalid_token", id="impersonation"
        ),
        pytest.param({"sts": "pending"}, "auth.invalid_token", id="pending session"),
        pytest.param(
            {"azp": "https://evil.example"}, "auth.invalid_token", id="another origin"
        ),
    ],
)
async def test_a_grant_passes_no_other_check(
    verifier: ClerkTokenVerifier, signer: Signer, claims: dict[str, Any], code: str
) -> None:
    """A granted account is still refused for everything any account is."""
    token = signer.token(workshop={"grants": ["*"]}, **claims)

    assert await _code(verifier, token) == code


@pytest.mark.parametrize(
    ("fva", "minutes_ago"),
    [
        ([0, -1], 0),
        ([5, -1], 5),
        ([7, 3], 7),
    ],
)
async def test_the_first_factor_age_becomes_a_time(
    verifier: ClerkTokenVerifier, signer: Signer, fva: list[int], minutes_ago: int
) -> None:
    """``fva[0]`` is minutes since the first factor, counted from ``iat``."""
    issued_at = int(time.time())

    owner = await verifier.verify(signer.token(iat=issued_at, fva=fva))

    assert owner.first_factor_at == issued_at - minutes_ago * 60


@pytest.mark.parametrize(
    "fva",
    [[-1, -1], [], [5], "5", [True, -1], ["5", -1], [5.0, -1], None, REMOVE],
)
async def test_an_unreadable_factor_age_says_nothing(
    verifier: ClerkTokenVerifier, signer: Signer, fva: Any
) -> None:
    """Anything but a pair of whole numbers means "unknown", never "recent"."""
    owner = await verifier.verify(signer.token(fva=fva))

    assert owner.first_factor_at is None


async def test_a_full_owner_is_returned(
    verifier: ClerkTokenVerifier, signer: Signer
) -> None:
    """Identity, first-factor time and plan, and nothing else."""
    issued_at = int(time.time())

    owner = await verifier.verify(signer.token(iat=issued_at))

    assert owner == Owner(
        id=clerk_owner_id(ISSUER, SUBJECT),
        first_factor_at=issued_at,
        may_use=True,
    )


async def test_an_es256_token_is_accepted(signer: Signer) -> None:
    """Both asymmetric algorithms are supported."""
    es_signer = Signer(key_id="es", algorithm="ES256", claims=signer.claims)
    verifier = ClerkTokenVerifier(
        issuer=ISSUER,
        authorized_parties=(PARTY,),
        required_feature=FEATURE,
        keys=StaticKeySource([es_signer.jwk()]),
    )

    owner = await verifier.verify(es_signer.token())

    assert owner.id == clerk_owner_id(ISSUER, SUBJECT)


async def test_a_second_authorized_party_is_accepted(signer: Signer) -> None:
    """Every configured origin is allowed, exactly."""
    verifier = ClerkTokenVerifier(
        issuer=ISSUER,
        authorized_parties=("https://a.example.test", PARTY),
        required_feature=FEATURE,
        keys=StaticKeySource([signer.jwk()]),
    )

    assert (await verifier.verify(signer.token())).may_use


async def test_a_token_within_the_clock_leeway_is_still_accepted(
    verifier: ClerkTokenVerifier, signer: Signer
) -> None:
    """Clerk tokens live a minute; a few seconds of skew must not refuse them."""
    token = signer.token(exp=int(time.time()) - LEEWAY_SECONDS + 10)

    assert (await verifier.verify(token)).may_use


NOW = int(time.time())


@pytest.mark.parametrize(
    "claims",
    [
        pytest.param({"exp": NOW - LEEWAY_SECONDS - 5}, id="expired"),
        pytest.param({"nbf": NOW + 3600, "iat": NOW + 3600}, id="not valid yet"),
        pytest.param({"exp": REMOVE}, id="no expiry"),
        pytest.param({"iat": REMOVE}, id="no issued-at"),
        pytest.param({"nbf": REMOVE}, id="no not-before"),
        pytest.param({"iss": REMOVE}, id="no issuer"),
        pytest.param({"iss": "https://clerk.evil.example"}, id="wrong issuer"),
        pytest.param({"iss": ISSUER + "/"}, id="issuer with a trailing slash"),
        pytest.param({"sub": REMOVE}, id="no subject"),
        pytest.param({"sub": ""}, id="empty subject"),
        pytest.param({"sub": "2TestUserAbc123"}, id="subject without the user prefix"),
        pytest.param({"sub": "user_"}, id="bare user prefix"),
        pytest.param({"sub": "user_a|b"}, id="subject with a separator"),
        pytest.param({"sub": "org_2TestOrg"}, id="an organization, not a user"),
        pytest.param({"sub": 42}, id="subject is not a string"),
        pytest.param({"v": REMOVE}, id="no version"),
        pytest.param({"v": 1}, id="version 1"),
        pytest.param({"v": 3}, id="an unknown later version"),
        pytest.param({"v": "2"}, id="version as a string"),
        pytest.param({"v": True}, id="version as a boolean"),
        pytest.param({"sts": "pending"}, id="pending session"),
        pytest.param({"sts": "unknown"}, id="unknown session status"),
        pytest.param({"azp": REMOVE}, id="no authorized party"),
        pytest.param({"azp": "https://evil.example"}, id="foreign authorized party"),
        pytest.param({"azp": PARTY + "/"}, id="party with a trailing slash"),
        pytest.param({"azp": [PARTY]}, id="party as a list"),
        pytest.param(
            {"act": {"iss": "https://dashboard.clerk.com", "sub": "user_admin"}},
            id="impersonation",
        ),
        pytest.param({"act": None}, id="an actor claim of any kind"),
        pytest.param({"aud": "authenticated"}, id="an audience Clerk never sets"),
    ],
)
async def test_an_unacceptable_claim_is_refused(
    verifier: ClerkTokenVerifier, signer: Signer, claims: dict[str, Any]
) -> None:
    """Each check fails closed, and all fail with the same code."""
    assert await _code(verifier, signer.token(**claims)) == "auth.invalid_token"


_SUBJECTS = json.loads(
    (
        Path(__file__).parents[1] / "fixtures" / "owner-id" / "clerk-subjects-v1.json"
    ).read_text(encoding="utf-8")
)


@pytest.mark.parametrize("subject", _SUBJECTS["accepted"])
async def test_a_subject_at_the_edge_of_the_pattern_is_accepted(
    verifier: ClerkTokenVerifier, signer: Signer, subject: str
) -> None:
    """The shortest and longest user IDs name an owner.

    The browser reads the same file (creekmasons-account.test.ts): it names
    the local databases from the subject, so both must accept the same ones.
    """
    owner = await verifier.verify(signer.token(sub=subject))

    assert owner.id == clerk_owner_id(ISSUER, subject)


@pytest.mark.parametrize("subject", _SUBJECTS["refused"])
async def test_a_subject_just_outside_the_pattern_is_refused(
    verifier: ClerkTokenVerifier, signer: Signer, subject: str
) -> None:
    """One character too long, or one that is not a letter or digit."""
    assert await _code(verifier, signer.token(sub=subject)) == "auth.invalid_token"


async def test_an_active_session_status_is_accepted(
    verifier: ClerkTokenVerifier, signer: Signer
) -> None:
    """``active`` is the one status besides none that is not refused."""
    assert (await verifier.verify(signer.token(sts="active"))).may_use


@pytest.mark.parametrize(
    "value",
    [
        pytest.param(False, id="false"),
        pytest.param("true", id="a string, not a boolean"),
        pytest.param(1, id="a number"),
        pytest.param(REMOVE, id="absent: the instance does not add the claim"),
    ],
)
async def test_an_unverified_email_is_refused(
    verifier: ClerkTokenVerifier, signer: Signer, value: Any
) -> None:
    """The custom claim must be exactly ``true`` (defence in depth)."""
    token = signer.token(email_verified=value)

    assert await _code(verifier, token) == "auth.email_not_verified"


async def test_a_token_signed_by_another_key_is_refused(
    verifier: ClerkTokenVerifier,
) -> None:
    """Reusing the trusted key ID does not make a foreign signature valid."""
    impostor = Signer(algorithm="RS256")

    assert await _code(verifier, impostor.token()) == "auth.invalid_token"


async def test_a_symmetric_token_is_refused(verifier: ClerkTokenVerifier) -> None:
    """``HS256`` is never accepted, even naming a known key ID."""
    token = jwt.encode(
        {"iss": ISSUER, "sub": SUBJECT},
        "a-shared-secret-long-enough-for-hs256-ok",
        algorithm="HS256",
        headers={"kid": "ins_test_key_1"},
    )

    assert await _code(verifier, token) == "auth.invalid_token"


async def test_an_oversized_token_is_refused_unparsed(
    verifier: ClerkTokenVerifier,
) -> None:
    """A huge header is refused before any parsing."""
    assert await _code(verifier, "a" * (MAX_TOKEN_LENGTH + 1)) == "auth.invalid_token"


async def test_garbage_is_refused(verifier: ClerkTokenVerifier) -> None:
    """Anything that is not a JWT is an invalid token."""
    assert await _code(verifier, "not.a.jwt") == "auth.invalid_token"
