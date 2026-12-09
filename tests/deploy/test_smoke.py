"""The deploy smoke check: `scripts/smoke.sh` (issue 61; ADR-0011).

After each deploy the pipeline asks the environment's public origin three
things: is the API process up (`/v1/health`), can it use its database
(`/v1/ready`), and is the app served with its security headers. All three
go through the same origin the browser uses, so they also prove the Pages
proxy reaches the API. The check uses no account and touches no data.

`curl` is replaced by a stand-in that answers from files, keyed by path.
"""

import shutil
from pathlib import Path

import pytest

from tests.deploy.conftest import Bench

SCRIPT = "scripts/smoke.sh"
ORIGIN = "https://dev.warmly.example"
HEALTHY = '{"status":"ok","version":"0.1.0"}'
READY = '{"status":"ready","checks":{"database":"ok"}}'
APP_HEADERS = (
    "HTTP/2 200\r\n"
    "content-security-policy: default-src 'none'; frame-ancestors 'none'\r\n"
    "strict-transport-security: max-age=63072000; includeSubDomains\r\n"
    "x-content-type-options: nosniff\r\n"
    "\r\n"
)

# The stand-in reads the URL (the last argument), finds the answer for its
# path, writes the body and headers where `-o` and `-D` say, and prints the
# status as `-w '%{http_code}'` would.
CURL = r"""
url="${!#}"
path="${url#*://*/}"
key="$(printf '%s' "/$path" | tr '/' '_')"
body="" headers=""
while [[ $# -gt 0 ]]; do
    case "$1" in
    -o) body="$2"; shift ;;
    -D) headers="$2"; shift ;;
    esac
    shift
done
answers="$(dirname "$0")/../answers"
[[ -f "$answers/$key.status" ]] || exit 7
cat "$answers/$key.body" > "$body" 2>/dev/null || : > "$body"
cat "$answers/$key.headers" > "$headers" 2>/dev/null || : > "$headers"
cat "$answers/$key.status"
"""


def answer(
    bench: Bench, path: str, status: int, body: str = "", headers: str = ""
) -> None:
    """Make the stand-in answer ``path`` with this status, body and headers."""
    folder = bench.root / "answers"
    folder.mkdir(exist_ok=True)
    key = path.replace("/", "_")
    (folder / f"{key}.status").write_text(str(status), encoding="utf-8")
    (folder / f"{key}.body").write_text(body, encoding="utf-8")
    (folder / f"{key}.headers").write_text(headers, encoding="utf-8")


@pytest.fixture
def healthy(bench: Bench) -> Bench:
    """A bench whose environment answers every check correctly."""
    bench.tool("curl", CURL)
    bench.tool("sleep")
    answer(bench, "/v1/health", 200, HEALTHY)
    answer(bench, "/v1/ready", 200, READY)
    answer(bench, "/", 200, "<!doctype html>", APP_HEADERS)
    return bench


def smoke(bench: Bench, *arguments: str, attempts: str = "2") -> "Result":
    """Run the smoke check with a short retry budget."""
    finished = bench.run(
        SCRIPT, *arguments, SMOKE_ATTEMPTS=attempts, SMOKE_DELAY_SECONDS="0"
    )
    return Result(finished.returncode, finished.stdout, finished.stderr)


class Result:
    """What a run of the script left behind."""

    def __init__(self, code: int, out: str, err: str) -> None:
        """Keep the exit code and both outputs."""
        self.code = code
        self.out = out
        self.err = err


class TestAHealthyEnvironment:
    """A deployed environment that answers correctly passes."""

    def test_passes_when_health_readiness_and_headers_hold(
        self, healthy: Bench
    ) -> None:
        """All three checks pass and the script exits 0 (AC-24)."""
        result = smoke(healthy, ORIGIN)

        assert result.code == 0, result.err
        assert "health: ok" in result.out
        assert "ready: ok" in result.out
        assert "app headers: ok" in result.out

    def test_asks_only_the_public_origin_through_the_app_s_own_paths(
        self, healthy: Bench
    ) -> None:
        """Every request goes to the origin given, under its own paths."""
        smoke(healthy, ORIGIN)

        urls = [call.split()[-1] for call in healthy.calls("curl")]
        assert urls == [f"{ORIGIN}/v1/health", f"{ORIGIN}/v1/ready", f"{ORIGIN}/"]

    def test_waits_for_a_deploy_that_is_still_starting(self, healthy: Bench) -> None:
        """A first refusal is retried, up to the budget, before failing."""
        flag = healthy.root / "started"
        healthy.tool(
            "curl",
            f'if [[ ! -f "{flag}" ]]; then touch "{flag}"; exit 7; fi\n{CURL}',
        )

        result = smoke(healthy, ORIGIN, attempts="3")

        assert result.code == 0, result.err
        assert len(healthy.calls("sleep")) == 1


class TestABrokenEnvironment:
    """Each way an environment can be wrong fails the check."""

    def test_fails_when_the_database_is_not_usable(self, healthy: Bench) -> None:
        """A 503 from readiness fails, after the retries (AC-24)."""
        answer(healthy, "/v1/ready", 503, '{"code":"service.not_ready"}')

        result = smoke(healthy, ORIGIN)

        assert result.code == 1
        assert "ready: FAILED" in result.err
        ready_calls = [c for c in healthy.calls("curl") if c.endswith("/v1/ready")]
        assert len(ready_calls) == 2

    def test_fails_when_the_api_is_unreachable(self, healthy: Bench) -> None:
        """No answer at all is a failure, never a pass."""
        (healthy.root / "answers" / "_v1_health.status").unlink()

        result = smoke(healthy, ORIGIN)

        assert result.code == 1
        assert "health: FAILED" in result.err

    def test_fails_when_health_answers_200_with_the_wrong_body(
        self, healthy: Bench
    ) -> None:
        """A page that is not the API (the app's index.html) does not count."""
        answer(healthy, "/v1/health", 200, "<!doctype html>")

        result = smoke(healthy, ORIGIN)

        assert result.code == 1
        assert "health: FAILED" in result.err

    @pytest.mark.parametrize(
        "missing",
        [
            "content-security-policy",
            "strict-transport-security",
            "x-content-type-options",
        ],
    )
    def test_fails_when_the_app_lacks_a_security_header(
        self, healthy: Bench, missing: str
    ) -> None:
        """The host must send the headers of config/security-headers.ts."""
        headers = "".join(
            line + "\r\n"
            for line in APP_HEADERS.split("\r\n")
            if line and not line.startswith(missing)
        )
        answer(healthy, "/", 200, "<!doctype html>", headers)

        result = smoke(healthy, ORIGIN)

        assert result.code == 1
        assert "app headers: FAILED" in result.err

    def test_fails_when_the_policy_allows_framing(self, healthy: Bench) -> None:
        """A policy without `frame-ancestors 'none'` is not the app's policy."""
        answer(
            healthy,
            "/",
            200,
            "<!doctype html>",
            APP_HEADERS.replace(" frame-ancestors 'none'", ""),
        )

        result = smoke(healthy, ORIGIN)

        assert result.code == 1

    def test_runs_every_check_even_after_one_fails(self, healthy: Bench) -> None:
        """The report names every broken part, not only the first."""
        answer(healthy, "/v1/health", 500)
        answer(healthy, "/", 404)

        result = smoke(healthy, ORIGIN)

        assert result.code == 1
        assert "health: FAILED" in result.err
        assert "ready: ok" in result.out
        assert "app headers: FAILED" in result.err


class TestUsage:
    """The script refuses what it cannot check, before asking anything."""

    @pytest.mark.parametrize(
        "origin",
        [
            "",
            "http://dev.warmly.example",
            "https://dev.warmly.example/",
            "https://dev.warmly.example/v1",
            "dev.warmly.example",
            "https://dev.warmly.example?x=1",
        ],
    )
    def test_refuses_anything_but_a_bare_https_origin(
        self, healthy: Bench, origin: str
    ) -> None:
        """Exit 64, and no request is made."""
        result = smoke(healthy, *([origin] if origin else []))

        assert result.code == 64
        assert not healthy.calls("curl")

    @pytest.mark.parametrize("attempts", ["0", "x", "-1", "101"])
    def test_refuses_a_retry_budget_that_is_not_1_to_100(
        self, healthy: Bench, attempts: str
    ) -> None:
        """A budget of zero would pass nothing and fail nothing."""
        result = smoke(healthy, ORIGIN, attempts=attempts)

        assert result.code == 64
        assert not healthy.calls("curl")

    def test_could_not_run_without_curl(self, bench: Bench, tmp_path: Path) -> None:
        """Exit 2 when curl is missing: a check that did not run never passes."""
        only = tmp_path / "only"
        only.mkdir()
        for name in ("bash", "mktemp", "rm", "grep", "sleep", "cat", "tr"):
            found = shutil.which(name)
            assert found is not None
            (only / name).symlink_to(found)

        result = bench.run(SCRIPT, ORIGIN, PATH=str(only))

        assert result.returncode == 2
        assert "curl" in result.stderr
