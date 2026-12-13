"""The pre-deploy release step: migrate, then provision the API's login role.

Railway runs this before each new deployment of the API starts, in its own
container built from the same image, with the service's variables and the
private network (ADR-0020). A failure stops the deploy, and the deployment
already running keeps serving.

1. Apply pending migrations (``warmly.db.migrate``) with the administrative
   connection in ``WARMLY_MIGRATION_DATABASE_URL``.
2. Make sure the API's login role, ``warmly_api_login``, exists, can log in
   with the password in ``WARMLY_API_LOGIN_PASSWORD``, and can do nothing
   but become ``warmly_api`` (ADR-0002): ``NOINHERIT``, no superuser, no
   row-level-security bypass, no other role.

Railway generates that password, so no person ever handles a database
password. Only a SCRAM verifier of it is sent to the server, so no server
log can ever show it. Both steps are safe to run on every deploy: the
second time nothing changes, and a new password replaces the old one.

Run with ``python -m warmly.db.release``.
"""

import hmac
import os
import re
import sys
from collections.abc import Mapping
from dataclasses import dataclass, field
from urllib.parse import unquote, urlsplit

from psycopg import Connection, connect, sql
from psycopg.rows import TupleRow

from warmly.config import (
    API_LOGIN_CREDENTIAL_VAR,
    DATABASE_URL_VAR,
    MIGRATION_DATABASE_URL_VAR,
    Environment,
    SettingsError,
    check_production_database_url,
    read_environment,
)
from warmly.db.migrate import apply_migrations, discover

# The role the API logs in as, and the one it becomes for every transaction.
API_LOGIN_ROLE = "warmly_api_login"
API_ROLE = "warmly_api"

# Letters and digits only: the password goes into the API's connection URL
# as it is, where nothing else is safe without escaping. 32 is what the
# runbook asks Railway to generate.
_CREDENTIAL = re.compile(r"[A-Za-z0-9]{32,128}")

# Identifies this step among advisory locks, next to the migration lock.
_PROVISION_LOCK_ID = 7_274_651_002

# The exit code for "the variables do not describe a safe release": 78,
# ``EX_CONFIG`` in sysexits.h. Anything else that goes wrong exits 1.
REFUSED_EXIT = 78

_MISSING = "{} is required by the release step"
_BAD_CREDENTIAL = (
    f"{API_LOGIN_CREDENTIAL_VAR} must be 32 to 128 letters and digits, nothing else"
)
_MISSING_API_URL = f"{DATABASE_URL_VAR} is required in production"
_WRONG_API_LOGIN = (
    f"{DATABASE_URL_VAR} must log in as {API_LOGIN_ROLE} with the password in "
    f"{API_LOGIN_CREDENTIAL_VAR}"
)
_UNSAFE_ROLE = (
    "Role {} is a superuser, bypasses row-level security, may replicate or "
    "belongs to a role other than warmly_api. The release step will not "
    "change that: a person must remove it (docs/runbooks/railway.md)."
)


class ReleaseError(RuntimeError):
    """Raised when the database is not in a state the step may fix by itself."""


@dataclass(frozen=True)
class ReleaseSettings:
    """What the release step needs; both values are kept out of ``repr``."""

    environment: Environment
    admin_url: str = field(repr=False)
    login_credential: str = field(repr=False)


def _required(source: Mapping[str, str], name: str) -> str:
    """Read a variable that has no default.

    Raises:
        SettingsError: If it is unset or empty.
    """
    value = source.get(name, "")
    if not value:
        raise SettingsError(_MISSING.format(name))
    return value


def _check_api_url(api_url: str, credential: str) -> None:
    """Refuse an API URL that does not log in as the provisioned role.

    Raises:
        SettingsError: If it names another user, or another password.
    """
    parts = urlsplit(api_url)
    user = unquote(parts.username or "")
    given = unquote(parts.password or "")
    same = hmac.compare_digest(given.encode(), credential.encode())
    if user != API_LOGIN_ROLE or not same:
        raise SettingsError(_WRONG_API_LOGIN)


def load_release_settings(env: Mapping[str, str] | None = None) -> ReleaseSettings:
    """Read and check the release step's variables.

    Args:
        env: Variables to read; defaults to the process environment.

    Returns:
        The settings.

    Raises:
        SettingsError: If a variable is missing; the password is not 32 to
            128 letters and digits; or, in production, the administrative
            URL is local or unencrypted, or the API's own URL would not log
            in as the login role with this password. No message repeats a
            value.
    """
    source = os.environ if env is None else env
    environment = read_environment(source)
    # Only production checks the URLs below, and that is deliberate: a
    # development database is local and unencrypted, and the API there may
    # log in as any role.
    admin_url = _required(source, MIGRATION_DATABASE_URL_VAR)
    credential = _required(source, API_LOGIN_CREDENTIAL_VAR)
    if not _CREDENTIAL.fullmatch(credential):
        raise SettingsError(_BAD_CREDENTIAL)
    if environment == "production":
        check_production_database_url(admin_url, MIGRATION_DATABASE_URL_VAR)
        api_url = source.get(DATABASE_URL_VAR, "")
        if not api_url:
            raise SettingsError(_MISSING_API_URL)
        _check_api_url(api_url, credential)
    return ReleaseSettings(environment, admin_url, credential)


def _is_unsafe(conn: Connection[TupleRow], role: str) -> bool:
    """Report whether an existing role has more power than the API may have.

    It does not look at ``rolcreaterole``, ``rolcreatedb`` or
    ``rolcanlogin``: the ``ALTER ROLE`` that follows sets all three to what
    they must be, so nothing is left open by not refusing them here. The
    three it does check are the ones only a superuser may change.
    """
    row = conn.execute(
        "SELECT r.rolsuper OR r.rolbypassrls OR r.rolreplication OR EXISTS ("
        "  SELECT 1 FROM pg_auth_members m JOIN pg_roles g ON g.oid = m.roleid"
        "  WHERE m.member = r.oid AND g.rolname <> %s"
        ") FROM pg_roles r WHERE r.rolname = %s",
        (API_ROLE, role),
    ).fetchone()
    return row is not None and bool(row[0])


def _exists(conn: Connection[TupleRow], role: str) -> bool:
    """Report whether a role of this name exists."""
    row = conn.execute("SELECT 1 FROM pg_roles WHERE rolname = %s", (role,)).fetchone()
    return row is not None


def provision_api_login(
    conn: Connection[TupleRow], credential: str, *, role: str = API_LOGIN_ROLE
) -> None:
    """Create the API's login role, or bring it back to what it must be.

    In one transaction, under an advisory lock so two deploys cannot race:
    the role is created, or its attributes and password are set again, and
    it is made a member of ``warmly_api``. The password reaches the server
    only as a SCRAM-SHA-256 verifier, computed here.

    Args:
        conn: An administrative connection.
        credential: The new password.
        role: The role's name. Tests pass one of their own.

    Raises:
        ReleaseError: If the role exists and is a superuser, bypasses
            row-level security, may replicate, or belongs to another role.
            Nothing is changed then.
    """
    verifier = conn.pgconn.encrypt_password(
        credential.encode(), role.encode(), b"scram-sha-256"
    ).decode()
    name = sql.Identifier(role)
    with conn.transaction():
        conn.execute("SELECT pg_advisory_xact_lock(%s)", (_PROVISION_LOCK_ID,))
        if _is_unsafe(conn, role):
            raise ReleaseError(_UNSAFE_ROLE.format(role))
        # Superuser, BYPASSRLS and REPLICATION are named only on creation:
        # PostgreSQL lets only a superuser mention them in ALTER ROLE, and
        # an existing role was just checked not to have them.
        # Built from psycopg's composition objects only: the name is quoted
        # as an identifier and the verifier as a literal, never pasted in.
        verb, attributes = (
            ("ALTER ROLE ", " LOGIN NOINHERIT NOCREATEDB NOCREATEROLE PASSWORD ")
            if _exists(conn, role)
            else (
                "CREATE ROLE ",
                " LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOREPLICATION "
                "NOCREATEDB NOCREATEROLE PASSWORD ",
            )
        )
        conn.execute(
            sql.Composed(
                [sql.SQL(verb), name, sql.SQL(attributes), sql.Literal(verifier)]
            )
        )
        conn.execute(
            sql.Composed(
                [sql.SQL("GRANT "), sql.Identifier(API_ROLE), sql.SQL(" TO "), name]
            )
        )


def run(settings: ReleaseSettings, *, role: str = API_LOGIN_ROLE) -> list[str]:
    """Apply pending migrations, then provision the login role.

    Args:
        settings: Where and with what password.
        role: The login role's name. Tests pass one of their own.

    The two steps are not one transaction. If provisioning the role fails,
    the migrations already applied stay applied. That is safe because both
    steps can be run again: a migration is applied once and skipped after,
    and provisioning brings the role back to what it must be each time.

    Returns:
        The migration versions applied by this run.
    """
    with connect(settings.admin_url) as conn:
        applied = apply_migrations(conn, discover())
        provision_api_login(conn, settings.login_credential, role=role)
    return applied


def main(env: Mapping[str, str] | None = None) -> None:
    """Run the release step and report what it did.

    This is the pre-deploy command, so it reports to standard output, which
    Railway shows in the deploy log. The report holds migration versions and
    the role's name only, never a URL or a password.

    Args:
        env: Variables to read; defaults to the process environment.
    """
    applied = run(load_release_settings(env))
    print(f"Applied {len(applied)} migration(s): {', '.join(applied) or 'none'}")
    print(f"The API login role {API_LOGIN_ROLE} is ready.")


def cli(env: Mapping[str, str] | None = None) -> int:
    """Run the release step as a command, and say how it ended.

    A refusal over the variables is an ordinary outcome with an exit code of
    its own, so a caller (the image check in CI) can tell "refused to run"
    from "ran and failed" without reading the message.

    Args:
        env: Variables to read; defaults to the process environment.

    Returns:
        0 when the step ran; :data:`REFUSED_EXIT` when the variables do not
        describe a safe release, with the reason on standard error. The
        reason names a variable, never a value.
    """
    try:
        main(env)
    except SettingsError as error:
        print(f"Release step refused: {error}", file=sys.stderr)
        return REFUSED_EXIT
    return 0


if __name__ == "__main__":
    raise SystemExit(cli())
