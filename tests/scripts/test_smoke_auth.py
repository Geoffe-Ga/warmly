"""What the sign-in smoke test's script refuses before it starts anything.

`scripts/smoke-auth.sh` (issue 78; PRD SEC-006) must never go on with a
project's secret key, and must never add Warmly's schema to a database that
is not on this machine. These tests run the real script and check each
refusal: that it exits with 2, says why, starts nothing and repeats no key.

Nothing here needs Docker, a database or a network: every case ends before
the script would use them. The tools it would start are replaced by ones
that leave a mark if they are run. The script itself needs `node` and
`python`, as it says when either is missing, so these tests need `node`
too.
"""

import base64
import json
import os
import shutil
import stat
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "smoke-auth.sh"
STACK_SCRIPT = ROOT / "scripts" / "auth-stack.sh"
COULD_NOT_RUN = 2
USAGE = 64
LOCAL_DATABASE = "postgresql://warmly_admin@127.0.0.1:5432/warmly_dev"
PROJECT = "https://abcdefgh.supabase.co"
ADDRESS = "someone+{tag}@example.com"
NOT_PUBLISHABLE = "is not a publishable key"
ALREADY_ANSWERING = "Something is already answering"
LOCAL_API_HEALTH = "http://127.0.0.1:8000/v1/health"
SUPPLIED = "given-from-outside"


def old_style_key(role: str) -> str:
    """A token shaped like an older project's key, with a role inside."""

    def part(value: dict[str, str]) -> str:
        raw = json.dumps(value).encode()
        return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()

    return ".".join(
        [
            part({"alg": "HS256", "typ": "JWT"}),
            part({"iss": "supabase", "role": role}),
            "synthetic",
        ]
    )


@pytest.fixture
def stubs(tmp_path: Path) -> Path:
    """Stand-ins for what the script would start, which leave a mark.

    `curl` answers every request with success, so the script believes an
    API is already running and stops there: the last refusal before it
    would start anything. Each stand-in writes down what it was asked.
    """
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    for name in ("docker", "npx", "curl"):
        tool = bin_dir / name
        tool.write_text(
            f'#!/bin/sh\necho "$*" >> "{tmp_path}/{name}.ran"\nexit 0\n',
            encoding="utf-8",
        )
        tool.chmod(tool.stat().st_mode | stat.S_IXUSR)
    return tmp_path


def run(
    stubs: Path, *arguments: str, **settings: str
) -> subprocess.CompletedProcess[str]:
    """Run the script with the stand-ins first on the PATH.

    The interpreter's own folder comes next, so that the `python` the
    script calls is the one these tests run under, with the project in it.
    """
    environment = {
        key: value
        for key, value in os.environ.items()
        if not key.startswith("WARMLY_SMOKE_") and key != "WARMLY_DATABASE_URL"
    }
    interpreter = str(Path(sys.executable).parent)
    environment["PATH"] = os.pathsep.join(
        [str(stubs / "bin"), interpreter, environment["PATH"]]
    )
    environment["WARMLY_DATABASE_URL"] = LOCAL_DATABASE
    environment.update(settings)
    return subprocess.run(
        [str(SCRIPT), *arguments],
        cwd=ROOT,
        env=environment,
        capture_output=True,
        text=True,
        stdin=subprocess.DEVNULL,
        timeout=60,
        check=False,
    )


def started(stubs: Path) -> list[str]:
    """Name the things the script started."""
    return sorted(
        mark.stem for mark in stubs.glob("*.ran") if mark.stem in {"docker", "npx"}
    )


def asked_of_the_network(stubs: Path) -> list[str]:
    """List every request the script made, as the arguments given to curl."""
    mark = stubs / "curl.ran"
    return mark.read_text(encoding="utf-8").splitlines() if mark.is_file() else []


def assert_nothing_started(stubs: Path) -> None:
    """Fail if the script started anything or asked anything but its own API.

    The one request the script may make before it starts anything is to
    ask whether an API is already answering on this machine. A request
    anywhere else, a hosted project above all, is a failure.
    """
    found = started(stubs)
    assert not found, found
    elsewhere = [
        request
        for request in asked_of_the_network(stubs)
        if not request.endswith(LOCAL_API_HEALTH)
    ]
    assert not elsewhere, elsewhere


def hosted(key: str) -> dict[str, str]:
    """Build the settings for a hosted run with the given key."""
    return {
        "WARMLY_SMOKE_SUPABASE_URL": PROJECT,
        "WARMLY_SMOKE_ADDRESS": ADDRESS,
        "WARMLY_SMOKE_PUBLISHABLE_KEY": key,
    }


def test_an_argument_it_does_not_know_is_refused(stubs: Path) -> None:
    """Anything but `--hosted` is a mistake, not the local run."""
    result = run(stubs, "--production")

    assert result.returncode == USAGE
    assert "Usage:" in result.stderr
    assert_nothing_started(stubs)


@pytest.mark.parametrize("mode", [(), ("--hosted",)])
def test_a_database_that_is_not_on_this_machine_is_refused_first(
    stubs: Path, mode: tuple[str, ...]
) -> None:
    """The run adds a schema to its database, so only a local one is used."""
    result = run(
        stubs,
        *mode,
        **hosted("sb_publishable_synthetic"),
        WARMLY_DATABASE_URL="postgresql://someone@db.example.com:5432/production",
    )

    assert result.returncode == COULD_NOT_RUN
    assert "is not a database on this machine" in result.stderr
    assert_nothing_started(stubs)


@pytest.mark.parametrize(
    "missing",
    [
        "WARMLY_SMOKE_SUPABASE_URL",
        "WARMLY_SMOKE_PUBLISHABLE_KEY",
        "WARMLY_SMOKE_ADDRESS",
    ],
)
def test_a_hosted_run_with_a_setting_missing_says_which(
    stubs: Path, missing: str
) -> None:
    """Each of the three is needed, and the message names the one."""
    settings = hosted("sb_publishable_synthetic")
    del settings[missing]

    result = run(stubs, "--hosted", **settings)

    assert result.returncode == COULD_NOT_RUN
    assert f"{missing} is not set" in result.stderr
    assert_nothing_started(stubs)


def test_a_missing_setting_is_reported_before_the_key_is_looked_at(
    stubs: Path,
) -> None:
    """With no project named and a secret key given, the first is what is said."""
    settings = hosted("sb_secret_synthetic")
    del settings["WARMLY_SMOKE_SUPABASE_URL"]

    result = run(stubs, "--hosted", **settings)

    assert result.returncode == COULD_NOT_RUN
    assert "WARMLY_SMOKE_SUPABASE_URL is not set" in result.stderr
    assert NOT_PUBLISHABLE not in result.stderr
    assert_nothing_started(stubs)


@pytest.mark.parametrize(
    "url", ["http://abcdefgh.supabase.co", "abcdefgh.supabase.co", "https://"]
)
def test_a_hosted_project_that_is_not_reached_over_https_is_refused(
    stubs: Path, url: str
) -> None:
    """A hosted project is never talked to in the clear."""
    settings = hosted("sb_publishable_synthetic")
    settings["WARMLY_SMOKE_SUPABASE_URL"] = url

    result = run(stubs, "--hosted", **settings)

    assert result.returncode == COULD_NOT_RUN
    assert "must be an https address" in result.stderr
    assert_nothing_started(stubs)


def test_an_https_address_is_taken_whatever_case_its_scheme_is_in(
    stubs: Path,
) -> None:
    """`HTTPS://` is as good as `https://`."""
    settings = hosted("sb_publishable_synthetic")
    settings["WARMLY_SMOKE_SUPABASE_URL"] = "HTTPS://abcdefgh.supabase.co"

    result = run(stubs, "--hosted", **settings)

    assert "must be an https address" not in result.stderr
    assert ALREADY_ANSWERING in result.stderr
    assert_nothing_started(stubs)


@pytest.mark.parametrize(
    "key",
    [
        "sb_secret_synthetic",
        old_style_key("service_role"),
        old_style_key("supabase_admin"),
        "not-a-key-of-any-kind",
        "eyJ.not-base64-json.x",
    ],
    ids=[
        "new-style secret",
        "old-style service role",
        "old-style other role",
        "not a key",
        "a token that cannot be read",
    ],
)
def test_a_hosted_run_goes_no_further_with_a_key_that_is_not_publishable(
    stubs: Path, key: str
) -> None:
    """A secret key stops the run, and is never repeated in what it says.

    An older project's service-role key is a signed token that does not say
    `service_role` in plain sight: only reading the role inside tells it
    from the publishable one.
    """
    assert "service_role" not in key

    result = run(stubs, "--hosted", **hosted(key))

    assert result.returncode == COULD_NOT_RUN
    assert NOT_PUBLISHABLE in result.stderr
    assert key not in result.stdout + result.stderr
    assert_nothing_started(stubs)


@pytest.mark.parametrize(
    "key",
    ["sb_publishable_synthetic", old_style_key("anon")],
    ids=["new-style publishable", "old-style anon"],
)
def test_a_hosted_run_goes_on_with_a_publishable_key(stubs: Path, key: str) -> None:
    """Both forms of the public key pass, and stop only at the next check."""
    result = run(stubs, "--hosted", **hosted(key))

    assert NOT_PUBLISHABLE not in result.stderr
    # The stand-in `curl` says an API is already running, which is the
    # next thing the script refuses.
    assert result.returncode == COULD_NOT_RUN
    assert ALREADY_ANSWERING in result.stderr
    assert_nothing_started(stubs)


def path_without(tool: str, scratch: Path) -> str:
    """Build the PATH as it is, with one tool taken out and nothing else.

    A folder that holds the tool is replaced by a folder of links to
    everything else in it, so whatever shares a folder with the tool (the
    shell itself, on some machines) is still found.
    """
    folders = []
    for index, folder in enumerate(os.environ["PATH"].split(os.pathsep)):
        original = Path(folder)
        if not folder or not (original / tool).exists():
            folders.append(folder)
            continue
        mirror = scratch / f"path-{index}"
        mirror.mkdir()
        for entry in original.iterdir():
            if entry.name != tool:
                (mirror / entry.name).symlink_to(entry)
        folders.append(str(mirror))
    return os.pathsep.join(folders)


def test_the_script_says_so_when_node_is_missing(stubs: Path, tmp_path: Path) -> None:
    """Without `node` the key cannot be read, which is not the key's fault."""
    without_node = path_without("node", tmp_path)
    assert shutil.which("node", path=without_node) is None
    assert shutil.which("bash", path=without_node) is not None

    result = run(
        stubs, "--hosted", **hosted("sb_publishable_synthetic"), PATH=without_node
    )

    assert result.returncode == COULD_NOT_RUN
    assert "node is not on the PATH" in result.stderr
    assert NOT_PUBLISHABLE not in result.stderr


def test_the_local_stack_uses_no_key_or_password_it_is_given(tmp_path: Path) -> None:
    """Its signing key and passwords are its own, whatever is in the environment.

    The stand-in `docker` writes down what the stack was started with.
    """
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    seen = tmp_path / "seen"
    docker = bin_dir / "docker"
    docker.write_text(
        "#!/bin/sh\n"
        'case "$*" in *" up "*) env | grep "^WARMLY_SMOKE_" > "'
        + str(seen)
        + '";; esac\n'
        "exit 0\n",
        encoding="utf-8",
    )
    curl = bin_dir / "curl"
    curl.write_text("#!/bin/sh\nexit 0\n", encoding="utf-8")
    for tool in (docker, curl):
        tool.chmod(tool.stat().st_mode | stat.S_IXUSR)
    # Marked values, so that one that got through would be recognised.
    # None is shaped like a credential: they are words.
    supplied = {
        name: f"{SUPPLIED}-{index}"
        for index, name in enumerate(
            (
                "WARMLY_SMOKE_DB_PASSWORD",
                "WARMLY_SMOKE_DB_URL",
                "WARMLY_SMOKE_UNUSED_SECRET",
                "WARMLY_SMOKE_JWT_KEYS",
            )
        )
    }
    environment = os.environ | supplied
    environment["PATH"] = os.pathsep.join([str(bin_dir), environment["PATH"]])

    result = subprocess.run(
        [str(STACK_SCRIPT), "up"],
        cwd=ROOT,
        env=environment,
        capture_output=True,
        text=True,
        stdin=subprocess.DEVNULL,
        timeout=60,
        check=False,
    )

    assert result.returncode == 0, result.stderr
    started_with = dict(
        line.split("=", maxsplit=1)
        for line in seen.read_text(encoding="utf-8").splitlines()
    )
    assert set(started_with) == set(supplied)
    for name, value in supplied.items():
        assert started_with[name] != value, name
        assert SUPPLIED not in started_with[name], name
    assert '"alg":"ES256"' in started_with["WARMLY_SMOKE_JWT_KEYS"]
