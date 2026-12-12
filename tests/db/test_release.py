"""The pre-deploy release step against a real PostgreSQL (ADR-0020).

It applies migrations, then makes sure the API's login role exists with the
password Railway generated: able to log in and to become ``warmly_api``, and
nothing else. Every test uses a role of its own, because roles belong to the
whole cluster and tests run side by side.
"""

import base64
import hashlib
import hmac
from collections.abc import Iterator
from urllib.parse import urlsplit, urlunsplit
from uuid import uuid4

import psycopg
import pytest
from psycopg import sql

from tests.db.conftest import throwaway_database
from warmly.db.release import (
    ReleaseError,
    ReleaseSettings,
    provision_api_login,
    run,
)

CREDENTIAL = "Q7" * 18
ROTATED = "r9" * 20


@pytest.fixture
def role(admin_url: str) -> Iterator[str]:
    """A login role name used by one test, dropped afterwards."""
    name = f"warmly_api_login_{uuid4().hex[:10]}"
    yield name
    with psycopg.connect(admin_url, autocommit=True) as conn:
        conn.execute(sql.SQL("DROP ROLE IF EXISTS {}").format(sql.Identifier(name)))


@pytest.fixture
def fresh_database(admin_url: str) -> Iterator[str]:
    """An empty database for one test, as Railway's is before the first deploy."""
    with throwaway_database(admin_url) as url:
        yield url


def _as(url: str, role: str, credential: str) -> str:
    """The same database, logging in as ``role``."""
    parts = urlsplit(url)
    host = parts.hostname or "127.0.0.1"
    port = f":{parts.port}" if parts.port else ""
    return urlunsplit(parts._replace(netloc=f"{role}:{credential}@{host}{port}"))


def _attributes(admin_url: str, role: str) -> dict[str, bool]:
    """The role's attributes as PostgreSQL holds them."""
    with psycopg.connect(admin_url) as conn:
        row = conn.execute(
            "SELECT rolcanlogin, rolinherit, rolsuper, rolbypassrls, "
            "rolcreatedb, rolcreaterole, rolreplication "
            "FROM pg_roles WHERE rolname = %s",
            (role,),
        ).fetchone()
    assert row is not None
    names = ("login", "inherit", "super", "bypassrls", "createdb", "createrole", "repl")
    return dict(zip(names, row, strict=True))


def _memberships(admin_url: str, role: str) -> list[str]:
    """The roles ``role`` belongs to."""
    with psycopg.connect(admin_url) as conn:
        rows = conn.execute(
            "SELECT granted.rolname FROM pg_auth_members m "
            "JOIN pg_roles granted ON granted.oid = m.roleid "
            "JOIN pg_roles member ON member.oid = m.member "
            "WHERE member.rolname = %s ORDER BY 1",
            (role,),
        ).fetchall()
    return [name for (name,) in rows]


def _stored_verifier(admin_url: str, role: str) -> str:
    """What the server stored as the role's password."""
    with psycopg.connect(admin_url) as conn:
        row = conn.execute(
            "SELECT rolpassword FROM pg_authid WHERE rolname = %s", (role,)
        ).fetchone()
    assert row is not None
    stored: str = row[0]
    return stored


def _verifier_matches(verifier: str, credential: str) -> bool:
    """Check a SCRAM-SHA-256 verifier against a password (RFC 5802, 7677).

    The test database may let local connections in without a password, so
    the password is checked against what the server stored instead of by
    logging in.
    """
    scheme, salt_part, keys = verifier.split("$")
    iterations, salt = salt_part.split(":")
    stored_key, _server_key = keys.split(":")
    salted = hashlib.pbkdf2_hmac(
        "sha256", credential.encode(), base64.b64decode(salt), int(iterations)
    )
    client_key = hmac.new(salted, b"Client Key", hashlib.sha256).digest()
    return scheme == "SCRAM-SHA-256" and hmac.compare_digest(
        hashlib.sha256(client_key).digest(), base64.b64decode(stored_key)
    )


def _admin_conn(url: str) -> psycopg.Connection[tuple[object, ...]]:
    """An administrative connection to ``url``."""
    return psycopg.connect(url)


def test_a_first_deploy_migrates_and_creates_the_login_role(
    admin_url: str, fresh_database: str, role: str
) -> None:
    """From an empty database: every migration, then the role, once."""
    applied = run(ReleaseSettings("test", fresh_database, CREDENTIAL), role=role)

    assert applied
    assert _attributes(admin_url, role) == {
        "login": True,
        "inherit": False,
        "super": False,
        "bypassrls": False,
        "createdb": False,
        "createrole": False,
        "repl": False,
    }
    assert _memberships(admin_url, role) == ["warmly_api"]
    assert _verifier_matches(_stored_verifier(admin_url, role), CREDENTIAL)


def test_the_server_is_never_sent_the_password_itself(
    admin_url: str, database_url: str, role: str
) -> None:
    """Only a SCRAM verifier is sent, so no server log can hold the password."""
    with _admin_conn(database_url) as conn:
        provision_api_login(conn, CREDENTIAL, role=role)

    stored = _stored_verifier(admin_url, role)
    assert stored.startswith("SCRAM-SHA-256$")
    assert CREDENTIAL not in stored


def test_running_again_changes_nothing(
    admin_url: str, fresh_database: str, role: str
) -> None:
    """Every deploy runs the step; a second run with the same password is a no-op.

    No migration is applied twice and the role keeps its attributes,
    membership and password.
    """
    settings = ReleaseSettings("test", fresh_database, CREDENTIAL)
    run(settings, role=role)
    before = (_attributes(admin_url, role), _memberships(admin_url, role))

    assert not run(settings, role=role)
    assert (_attributes(admin_url, role), _memberships(admin_url, role)) == before
    assert _verifier_matches(_stored_verifier(admin_url, role), CREDENTIAL)


def test_a_new_password_replaces_the_old_one(
    admin_url: str, database_url: str, role: str
) -> None:
    """Rotating is changing the Railway variable and deploying (runbook)."""
    with _admin_conn(database_url) as conn:
        provision_api_login(conn, CREDENTIAL, role=role)
        provision_api_login(conn, ROTATED, role=role)

    stored = _stored_verifier(admin_url, role)
    assert _verifier_matches(stored, ROTATED)
    assert not _verifier_matches(stored, CREDENTIAL)


def test_the_login_role_cannot_bypass_row_level_security(
    database_url: str, role: str
) -> None:
    """Logged in as the role, nothing is readable but through the policies.

    On its own the role cannot even read the schema (NOINHERIT). As
    ``warmly_api`` with no owner set, it sees none of a row that exists.
    """
    with _admin_conn(database_url) as conn:
        provision_api_login(conn, CREDENTIAL, role=role)
        conn.execute(
            "INSERT INTO warmly_private.policy_probe (owner_id, note) "
            "VALUES (gen_random_uuid(), 'probe')"
        )
        conn.commit()

    with psycopg.connect(_as(database_url, role, CREDENTIAL)) as conn:
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            conn.execute("SELECT count(*) FROM warmly_private.policy_probe")
        conn.rollback()
        conn.execute("SET ROLE warmly_api")
        row = conn.execute(
            "SELECT count(*) FROM warmly_private.policy_probe"
        ).fetchone()

    assert row == (0,)


@pytest.mark.parametrize("attribute", ["BYPASSRLS", "SUPERUSER", "REPLICATION"])
def test_a_role_that_was_given_a_dangerous_attribute_is_refused(
    admin_url: str, database_url: str, role: str, attribute: str
) -> None:
    """The deploy stops rather than run the API as such a role.

    Changing those attributes back needs a person: the step says so and
    leaves the role, and its old password, as they were.
    """
    with psycopg.connect(admin_url, autocommit=True) as conn:
        conn.execute(
            sql.SQL("CREATE ROLE {} LOGIN {} PASSWORD {}").format(
                sql.Identifier(role), sql.SQL(attribute), sql.Literal(CREDENTIAL)
            )
        )

    with _admin_conn(database_url) as conn, pytest.raises(ReleaseError, match=role):
        provision_api_login(conn, ROTATED, role=role)

    assert _verifier_matches(_stored_verifier(admin_url, role), CREDENTIAL)


def test_a_role_that_belongs_to_another_role_is_refused(
    admin_url: str, database_url: str, role: str
) -> None:
    """Membership of any role but ``warmly_api`` could lift the policies."""
    with psycopg.connect(admin_url, autocommit=True) as conn:
        conn.execute(sql.SQL("CREATE ROLE {} LOGIN").format(sql.Identifier(role)))
        conn.execute(
            sql.SQL("GRANT pg_read_all_data TO {}").format(sql.Identifier(role))
        )

    with _admin_conn(database_url) as conn, pytest.raises(ReleaseError, match=role):
        provision_api_login(conn, CREDENTIAL, role=role)

    assert _memberships(admin_url, role) == ["pg_read_all_data"]
