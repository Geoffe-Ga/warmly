"""A Creekmasons account's Warmly owner ID is fixed by its issuer and user (ADR-0018).

PRD §8, SEC-006. Owner IDs are UUIDs; a Clerk user ID is not, so the owner
is a name-based UUID. The browser derives the same value from the same
fixture file.
"""

import json
from pathlib import Path
from uuid import UUID, uuid5

from tests.auth.tokens import CLERK_ISSUER, CLERK_USER_ID
from warmly.auth.clerk import CLERK_OWNER_NAMESPACE, clerk_owner_id


def test_the_owner_namespace_never_changes() -> None:
    """Changing it would give every Creekmasons account a new, empty account."""
    fixed = UUID("379d40df-3257-43cc-a894-9f7395b1f05e")

    assert fixed == CLERK_OWNER_NAMESPACE


def test_the_owner_is_a_name_based_uuid_of_issuer_and_subject() -> None:
    """``iss + "|" + sub`` under the fixed namespace, as the ADR records."""
    expected = uuid5(CLERK_OWNER_NAMESPACE, f"{CLERK_ISSUER}|{CLERK_USER_ID}")

    assert clerk_owner_id(CLERK_ISSUER, CLERK_USER_ID) == expected
    assert expected.version == 5


OWNER_FIXTURE = Path(__file__).parents[1] / "fixtures" / "owner-id" / "clerk-v1.json"


def test_the_owner_matches_the_shared_fixture() -> None:
    """The browser derives the same IDs from the same fixture file.

    The app names its local databases after the owner, so the API and the
    browser must agree on it (src/auth/creekmasons-owner.ts).
    """
    cases = json.loads(OWNER_FIXTURE.read_text(encoding="utf-8"))["cases"]

    assert len(cases) >= 3
    for case in cases:
        assert str(clerk_owner_id(case["issuer"], case["subject"])) == case["owner"]
