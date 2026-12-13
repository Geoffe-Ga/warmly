"""What the pre-deploy release step needs before it touches a database.

The step applies migrations with the administrative URL and gives the API's
login role its password (ADR-0020). Both come from Railway variables; a
missing or unsafe one stops the deploy before anything changes.
"""

import psycopg
import pytest

from warmly.config import SettingsError
from warmly.db import release
from warmly.db.release import ReleaseSettings, load_release_settings

CREDENTIAL = "Abc123" * 6  # 36 letters and digits
ADMIN_URL = (
    "postgresql://postgres@postgres.railway.internal:5432/railway?sslmode=require"
)
API_URL = (
    f"postgresql://warmly_api_login:{CREDENTIAL}@postgres.railway.internal:5432"
    "/railway?sslmode=require"
)
PRODUCTION = {
    "WARMLY_ENV": "production",
    "WARMLY_MIGRATION_DATABASE_URL": ADMIN_URL,
    "WARMLY_API_LOGIN_PASSWORD": CREDENTIAL,
    "WARMLY_DATABASE_URL": API_URL,
}


def test_production_settings_are_read() -> None:
    """Railway's private host with sslmode=require is accepted."""
    settings = load_release_settings(PRODUCTION)

    assert settings == ReleaseSettings(
        environment="production", admin_url=ADMIN_URL, login_credential=CREDENTIAL
    )


def test_settings_never_show_the_url_or_the_password() -> None:
    """A printed settings object, as in a traceback, holds neither secret."""
    shown = repr(load_release_settings(PRODUCTION))

    assert CREDENTIAL not in shown
    assert "railway.internal" not in shown


def test_outside_production_the_api_url_is_not_checked() -> None:
    """Outside the image nothing about the API's own URL is required."""
    settings = load_release_settings(
        {
            "WARMLY_MIGRATION_DATABASE_URL": "postgresql://warmly_admin@127.0.0.1/x",
            "WARMLY_API_LOGIN_PASSWORD": CREDENTIAL,
        }
    )

    assert settings.environment == "development"


@pytest.mark.parametrize(
    "name", ["WARMLY_MIGRATION_DATABASE_URL", "WARMLY_API_LOGIN_PASSWORD"]
)
@pytest.mark.parametrize("environment", ["development", "production"])
def test_refuses_to_run_without_its_variables(name: str, environment: str) -> None:
    """Neither variable has a default, in any environment."""
    env = PRODUCTION | {"WARMLY_ENV": environment}
    del env[name]

    with pytest.raises(SettingsError, match=f"{name} is required"):
        load_release_settings(env)


@pytest.mark.parametrize(
    "credential",
    [
        "short1",
        "a" * 31,
        "has space " + "a" * 30,
        "url@unsafe/" + "a" * 30,
        "a" * 129,
        "é" * 32,
    ],
)
def test_refuses_a_password_that_is_short_or_not_letters_and_digits(
    credential: str,
) -> None:
    """The password goes into the API's connection URL as it is.

    Only letters and digits need no escaping there, and at least 32 of them
    is what Railway's generator is asked for. The message never repeats it.
    """
    env = PRODUCTION | {"WARMLY_API_LOGIN_PASSWORD": credential}

    with pytest.raises(SettingsError, match="WARMLY_API_LOGIN_PASSWORD") as error:
        load_release_settings(env)

    assert credential not in str(error.value)


@pytest.mark.parametrize(
    ("url", "reason"),
    [
        ("postgresql://postgres@postgres.railway.internal/railway", "sslmode"),
        (
            "postgresql://postgres@postgres.railway.internal/railway?sslmode=prefer",
            "sslmode",
        ),
        ("postgresql://postgres@127.0.0.1/railway?sslmode=require", "local"),
        ("postgresql://postgres@localhost/railway?sslmode=require", "local"),
    ],
)
def test_production_refuses_an_unencrypted_or_local_admin_url(
    url: str, reason: str
) -> None:
    """The same checks the API's own URL gets (``warmly.config``)."""
    env = PRODUCTION | {"WARMLY_MIGRATION_DATABASE_URL": url}

    with pytest.raises(SettingsError, match="WARMLY_MIGRATION_DATABASE_URL") as error:
        load_release_settings(env)

    assert reason in str(error.value)


def test_development_accepts_a_local_admin_url_without_tls() -> None:
    """The local database from docker-compose.dev.yml has no TLS."""
    env = {
        "WARMLY_ENV": "development",
        "WARMLY_MIGRATION_DATABASE_URL": "postgresql://warmly_admin@127.0.0.1/x",
        "WARMLY_API_LOGIN_PASSWORD": CREDENTIAL,
    }

    assert load_release_settings(env).admin_url.endswith("127.0.0.1/x")


def test_production_needs_the_api_url() -> None:
    """The step checks the API will connect as the role it provisions."""
    env = PRODUCTION.copy()
    del env["WARMLY_DATABASE_URL"]

    with pytest.raises(SettingsError, match="WARMLY_DATABASE_URL is required"):
        load_release_settings(env)


@pytest.mark.parametrize(
    "api_url",
    [
        # The admin URL: the API would run with every privilege.
        ADMIN_URL,
        f"postgresql://postgres:{CREDENTIAL}@postgres.railway.internal/railway?sslmode=require",
        # The right role with no password, or another one.
        "postgresql://warmly_api_login@postgres.railway.internal/railway?sslmode=require",
        API_URL.replace(CREDENTIAL, "Zz9" * 12),
    ],
)
def test_refuses_an_api_url_that_is_not_the_login_role_with_this_password(
    api_url: str,
) -> None:
    """A deploy whose API would connect any other way stops here.

    The message names the variables and never their values.
    """
    env = PRODUCTION | {"WARMLY_DATABASE_URL": api_url}

    with pytest.raises(SettingsError, match="WARMLY_DATABASE_URL") as error:
        load_release_settings(env)

    assert CREDENTIAL not in str(error.value)
    assert "Zz9" not in str(error.value)


def test_main_reports_versions_and_the_role_and_nothing_secret(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    """The deploy log shows what was done: never a URL or a password."""
    ran: list[ReleaseSettings] = []

    def fake_run(settings: ReleaseSettings) -> list[str]:
        """Stand in for the database work."""
        ran.append(settings)
        return ["20261124000001", "20261124000002"]

    monkeypatch.setattr(release, "run", fake_run)

    release.main(PRODUCTION)

    out = capsys.readouterr().out
    assert ran == [load_release_settings(PRODUCTION)]
    assert out == (
        "Applied 2 migration(s): 20261124000001, 20261124000002\n"
        "The API login role warmly_api_login is ready.\n"
    )
    assert CREDENTIAL not in out
    assert "railway.internal" not in out


def test_the_command_refuses_with_its_own_exit_code_when_a_variable_is_missing(
    capsys: pytest.CaptureFixture[str],
) -> None:
    """A caller can tell "refused to run" from "ran and failed" by the code."""
    code = release.cli({})

    captured = capsys.readouterr()
    assert code == release.REFUSED_EXIT == 78
    assert "WARMLY_MIGRATION_DATABASE_URL is required" in captured.err
    assert not captured.out


def test_the_command_refusal_never_repeats_a_value(
    capsys: pytest.CaptureFixture[str],
) -> None:
    """The reason names the variable that is wrong, and nothing it held."""
    canary = "canary"
    too_short = f"too-short-{canary}"
    env = PRODUCTION | {"WARMLY_API_LOGIN_PASSWORD": too_short}
    with_canary = ADMIN_URL.replace("postgres@", f"postgres:{canary}@")
    assert canary in with_canary
    env["WARMLY_MIGRATION_DATABASE_URL"] = with_canary

    code = release.cli(env)

    captured = capsys.readouterr()
    assert code == release.REFUSED_EXIT
    assert captured.err.startswith("Release step refused: ")
    assert canary not in captured.err


def test_the_command_exits_zero_when_the_step_ran(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    """Success is 0, and a failure of the work itself is not a refusal."""
    monkeypatch.setattr(release, "run", lambda _settings: [])

    assert release.cli(PRODUCTION) == 0
    assert "is ready" in capsys.readouterr().out

    def broken(_settings: ReleaseSettings) -> list[str]:
        """Stand in for database work that fails."""
        message = "the role is unsafe"
        raise release.ReleaseError(message)

    monkeypatch.setattr(release, "run", broken)
    with pytest.raises(release.ReleaseError):
        release.cli(PRODUCTION)


def test_main_reads_the_process_environment_by_default(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    """In the pre-deploy container the variables are the service's."""
    for name, value in PRODUCTION.items():
        monkeypatch.setenv(name, value)
    monkeypatch.setattr(release, "run", lambda _settings: [])

    release.main()

    assert capsys.readouterr().out.startswith("Applied 0 migration(s): none\n")


def test_a_failed_connection_never_shows_the_password() -> None:
    """What the driver says when it cannot connect goes to the deploy log.

    Nothing listens on port 1, so the connection is refused at once.
    """
    canary = "Canary" * 6
    url = f"postgresql://postgres@127.0.0.1:1/railway?password={canary}"

    with pytest.raises(psycopg.OperationalError) as refused:
        release.run(ReleaseSettings("development", url, CREDENTIAL))

    assert canary not in str(refused.value)
    assert canary not in repr(refused.value)
