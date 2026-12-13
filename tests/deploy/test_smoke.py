"""The deploy smoke check: ``scripts/smoke.sh`` (ADR-0020).

On Railway the app and the API are two origins. After a deploy the check
asks the API whether its process is up and can use its database, asks the
app whether it is served with its security policy (naming the API in
connect-src) on the root and on a deep link, and sends two CORS preflights:
one from the app origin, which must be allowed for exactly that origin, and
one from elsewhere, which must get no allow headers. It uses no account and
touches no data.

``curl`` is replaced by a stand-in that answers from files, keyed by the
method, the host, the path and any Origin header.
"""

import shutil
from dataclasses import dataclass
from pathlib import Path

import pytest

from tests.deploy.conftest import Bench

SCRIPT = "scripts/smoke.sh"
APP = "https://warmly.geoffe-gallinger.com"
API = "https://api.warmly.geoffe-gallinger.com"
OTHER = "https://smoke-check.invalid"
HEALTHY = '{"status":"ok","version":"0.1.0"}'
READY = '{"status":"ready","checks":{"database":"ok"}}'
POLICY = (
    "content-security-policy: default-src 'none'; script-src 'self'; "
    f"connect-src 'self' {API}; form-action 'self'; frame-ancestors 'none'\r\n"
)
APP_HEADERS = (
    "HTTP/2 200\r\n"
    f"{POLICY}"
    "strict-transport-security: max-age=63072000; includeSubDomains\r\n"
    "x-content-type-options: nosniff\r\n"
    "\r\n"
)
ALLOWED = (
    "HTTP/2 204\r\n"
    f"access-control-allow-origin: {APP}\r\n"
    "access-control-allow-methods: GET, POST, PUT, PATCH\r\n"
    "vary: Origin\r\n"
    "\r\n"
)
REFUSED = "HTTP/2 403\r\ncontent-type: application/problem+json\r\nvary: Origin\r\n\r\n"

# The stand-in reads the URL (the last argument), the method (-X) and any
# Origin header (-H), finds the answer for that key, writes the body and
# headers where -o and -D say, and prints the status as -w would.
CURL = r"""
url="${!#}"
method="GET" origin="" body="" headers=""
while [[ $# -gt 0 ]]; do
    case "$1" in
    -o) body="$2"; shift ;;
    -D) headers="$2"; shift ;;
    -X) method="$2"; shift ;;
    -H) case "$2" in Origin:*) origin="${2#Origin: }" ;; esac; shift ;;
    esac
    shift
done
key="$(printf '%s %s %s' "$method" "$url" "$origin" | tr -c 'A-Za-z0-9' '_')"
answers="$(dirname "$0")/../answers"
[[ -f "$answers/$key.status" ]] || exit 7
cat "$answers/$key.body" > "$body" 2>/dev/null || : > "$body"
cat "$answers/$key.headers" > "$headers" 2>/dev/null || : > "$headers"
cat "$answers/$key.status"
"""


def _key(method: str, url: str, origin: str) -> str:
    """The stand-in's file name for a request."""
    text = f"{method} {url} {origin}"
    return "".join(c if c.isascii() and c.isalnum() else "_" for c in text)


def _write(bench: Bench, key: str, status: int, body: str, headers: str) -> None:
    """Store one canned answer under the stand-in's key."""
    folder = bench.root / "answers"
    folder.mkdir(exist_ok=True)
    (folder / f"{key}.status").write_text(str(status), encoding="utf-8")
    (folder / f"{key}.body").write_text(body, encoding="utf-8")
    (folder / f"{key}.headers").write_text(headers, encoding="utf-8")


def answer(
    bench: Bench, url: str, status: int, body: str = "", headers: str = ""
) -> None:
    """Make the stand-in answer a plain GET of ``url``."""
    _write(bench, _key("GET", url, ""), status, body, headers)


def preflight_answer(bench: Bench, origin: str, status: int, headers: str) -> None:
    """Make the stand-in answer a preflight from ``origin``."""
    _write(bench, _key("OPTIONS", f"{API}/v1/health", origin), status, "", headers)


@pytest.fixture
def healthy(bench: Bench) -> Bench:
    """A bench whose two origins answer every check correctly."""
    bench.tool("curl", CURL)
    bench.tool("sleep")
    answer(bench, f"{API}/v1/health", 200, HEALTHY)
    answer(bench, f"{API}/v1/ready", 200, READY)
    answer(bench, f"{APP}/", 200, "<!doctype html>", APP_HEADERS)
    answer(bench, f"{APP}/journal", 200, "<!doctype html>", APP_HEADERS)
    preflight_answer(bench, APP, 204, ALLOWED)
    preflight_answer(bench, OTHER, 403, REFUSED)
    return bench


@dataclass(frozen=True)
class Result:
    """What a run of the script left behind."""

    code: int
    out: str
    err: str


def smoke(bench: Bench, *arguments: str, attempts: str = "2") -> Result:
    """Run the smoke check with a short retry budget."""
    finished = bench.run(
        SCRIPT, *arguments, SMOKE_ATTEMPTS=attempts, SMOKE_DELAY_SECONDS="0"
    )
    return Result(finished.returncode, finished.stdout, finished.stderr)


def without(headers: str, prefix: str) -> str:
    """The headers with every line starting with ``prefix`` left out."""
    return (
        "".join(
            line + "\r\n"
            for line in headers.split("\r\n")
            if line and not line.startswith(prefix)
        )
        + "\r\n"
    )


CHECKS = ("health", "ready", "app headers", "deep link", "cors allowed", "cors refused")


class TestAHealthyDeployment:
    """A deployment that answers correctly passes."""

    def test_passes_every_check(self, healthy: Bench) -> None:
        """All six checks pass and the script exits 0 (AC-24)."""
        result = smoke(healthy, APP, API)

        assert result.code == 0, result.err
        assert result.out.splitlines() == [f"{name}: ok" for name in CHECKS]

    def test_asks_each_origin_only_what_belongs_to_it(self, healthy: Bench) -> None:
        """The API is asked about itself and the app about the pages."""
        smoke(healthy, APP, API)

        urls = [call.split()[-1] for call in healthy.calls("curl")]
        assert urls == [
            f"{API}/v1/health",
            f"{API}/v1/ready",
            f"{APP}/",
            f"{APP}/journal",
            f"{API}/v1/health",
            f"{API}/v1/health",
        ]

    def test_sends_the_preflights_as_a_browser_would(self, healthy: Bench) -> None:
        """An OPTIONS with the Origin and the method it asks for."""
        smoke(healthy, APP, API)

        preflights = [call for call in healthy.calls("curl") if "-X OPTIONS" in call]
        assert len(preflights) == 2
        assert (
            f"-H Origin: {APP} -H Access-Control-Request-Method: GET" in preflights[0]
        )
        assert (
            f"-H Origin: {OTHER} -H Access-Control-Request-Method: GET" in preflights[1]
        )

    def test_only_ever_uses_https(self, healthy: Bench) -> None:
        """Every request refuses to follow anything but https."""
        smoke(healthy, APP, API)

        assert all("--proto =https" in call for call in healthy.calls("curl"))

    def test_waits_for_a_deploy_that_is_still_starting(self, healthy: Bench) -> None:
        """A first refusal is retried, up to the budget, before failing."""
        flag = healthy.root / "started"
        healthy.tool(
            "curl",
            f'if [[ ! -f "{flag}" ]]; then touch "{flag}"; exit 7; fi\n{CURL}',
        )

        result = smoke(healthy, APP, API, attempts="3")

        assert result.code == 0, result.err
        assert len(healthy.calls("sleep")) == 1


class TestABrokenApi:
    """Each way the API can be wrong fails the check."""

    def test_fails_when_the_database_is_not_usable(self, healthy: Bench) -> None:
        """A 503 from readiness fails, after the retries (AC-24)."""
        answer(healthy, f"{API}/v1/ready", 503, '{"code":"service.not_ready"}')

        result = smoke(healthy, APP, API)

        assert result.code == 1
        assert "ready: FAILED (last status: 503)" in result.err
        ready_calls = [c for c in healthy.calls("curl") if c.endswith("/v1/ready")]
        assert len(ready_calls) == 2

    def test_fails_when_the_api_is_unreachable(self, healthy: Bench) -> None:
        """No answer at all is a failure, never a pass."""
        (
            healthy.root / "answers" / f"{_key('GET', f'{API}/v1/health', '')}.status"
        ).unlink()

        result = smoke(healthy, APP, API)

        assert result.code == 1
        assert "health: FAILED (last status: no answer)" in result.err

    def test_fails_when_health_answers_200_with_the_wrong_body(
        self, healthy: Bench
    ) -> None:
        """A page that is not the API (the app's index.html) does not count."""
        answer(healthy, f"{API}/v1/health", 200, "<!doctype html>")

        result = smoke(healthy, APP, API)

        assert result.code == 1
        assert "health: FAILED" in result.err

    def test_fails_when_the_app_origin_is_not_allowed(self, healthy: Bench) -> None:
        """WARMLY_APP_ORIGIN unset or wrong: the app could not reach the API."""
        preflight_answer(healthy, APP, 403, REFUSED)

        result = smoke(healthy, APP, API)

        assert result.code == 1
        assert "cors allowed: FAILED (last status: 403)" in result.err

    def test_fails_when_another_origin_is_allowed(self, healthy: Bench) -> None:
        """An API set to allow some other origin is not one-origin CORS."""
        preflight_answer(
            healthy, APP, 204, ALLOWED.replace(APP, "https://warmly.example")
        )

        result = smoke(healthy, APP, API)

        assert result.code == 1
        assert "cors allowed: FAILED" in result.err

    def test_fails_when_the_allowed_origin_only_starts_with_the_app(
        self, healthy: Bench
    ) -> None:
        """The allowed origin must be the app's, not a longer one."""
        preflight_answer(healthy, APP, 204, ALLOWED.replace(APP, f"{APP}.evil.example"))

        result = smoke(healthy, APP, API)

        assert result.code == 1
        assert "cors allowed: FAILED" in result.err

    @pytest.mark.parametrize(
        "allow",
        [
            f"access-control-allow-origin: {OTHER}",
            "access-control-allow-origin: *",
            "access-control-allow-credentials: true",
        ],
    )
    def test_fails_when_any_other_origin_gets_an_allow_header(
        self, healthy: Bench, allow: str
    ) -> None:
        """A wildcard or an echo of any origin would let any site call it."""
        preflight_answer(healthy, OTHER, 204, f"HTTP/2 204\r\n{allow}\r\n\r\n")

        result = smoke(healthy, APP, API)

        assert result.code == 1
        assert "cors refused: FAILED" in result.err

    def test_fails_the_refused_preflight_when_nothing_answers(
        self, healthy: Bench
    ) -> None:
        """No answer is not a refusal: the check proved nothing."""
        key = _key("OPTIONS", f"{API}/v1/health", OTHER)
        (healthy.root / "answers" / f"{key}.status").unlink()

        result = smoke(healthy, APP, API)

        assert result.code == 1
        assert "cors refused: FAILED (last status: no answer)" in result.err


class TestABrokenApp:
    """Each way the Website can be wrong fails the check."""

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
        """The host must send the headers the build wrote to _headers."""
        answer(
            healthy, f"{APP}/", 200, "<!doctype html>", without(APP_HEADERS, missing)
        )

        result = smoke(healthy, APP, API)

        assert result.code == 1
        assert "app headers: FAILED" in result.err

    def test_fails_when_the_policy_allows_framing(self, healthy: Bench) -> None:
        """A policy without frame-ancestors 'none' is not the app's policy."""
        answer(
            healthy,
            f"{APP}/",
            200,
            "<!doctype html>",
            APP_HEADERS.replace("; frame-ancestors 'none'", ""),
        )

        result = smoke(healthy, APP, API)

        assert result.code == 1
        assert "app headers: FAILED" in result.err

    @pytest.mark.parametrize(
        "connect",
        [
            "connect-src 'self'",
            "connect-src 'self' https://api.warmly.example",
            f"connect-src 'self' {API}.evil.example",
            "connect-src 'self' https://apixwarmly.geoffe-gallinger.com",
        ],
    )
    def test_fails_when_the_policy_does_not_name_the_api(
        self, healthy: Bench, connect: str
    ) -> None:
        """A build made without VITE_API_ORIGIN could never reach the API."""
        headers = APP_HEADERS.replace(f"connect-src 'self' {API}", connect)
        answer(healthy, f"{APP}/", 200, "<!doctype html>", headers)

        result = smoke(healthy, APP, API)

        assert result.code == 1
        assert "app headers: FAILED" in result.err

    def test_fails_when_a_deep_link_is_not_the_app(self, healthy: Bench) -> None:
        """No fallback file set: a reload on a screen gets a 404."""
        answer(healthy, f"{APP}/journal", 404, "Not Found")

        result = smoke(healthy, APP, API)

        assert result.code == 1
        assert "deep link: FAILED (last status: 404)" in result.err

    def test_fails_when_a_deep_link_lacks_the_policy(self, healthy: Bench) -> None:
        """The fallback page must carry the same headers as the root."""
        answer(
            healthy,
            f"{APP}/journal",
            200,
            "<!doctype html>",
            without(APP_HEADERS, "content-security-policy"),
        )

        result = smoke(healthy, APP, API)

        assert result.code == 1
        assert "deep link: FAILED" in result.err

    def test_runs_every_check_even_after_one_fails(self, healthy: Bench) -> None:
        """The report names every broken part, not only the first."""
        answer(healthy, f"{API}/v1/health", 500)
        answer(healthy, f"{APP}/", 404)

        result = smoke(healthy, APP, API)

        assert result.code == 1
        assert "health: FAILED" in result.err
        assert "app headers: FAILED" in result.err
        assert result.out.splitlines() == [
            "ready: ok",
            "deep link: ok",
            "cors allowed: ok",
            "cors refused: ok",
        ]


class TestUsage:
    """The script refuses what it cannot check, before asking anything."""

    @pytest.mark.parametrize(
        "origins",
        [
            (),
            (APP,),
            (APP, API, API),
            (APP, APP),
            ("http://warmly.geoffe-gallinger.com", API),
            (APP, f"{API}/"),
            (f"{APP}/journal", API),
            ("warmly.geoffe-gallinger.com", API),
            (APP, f"{API}?x=1"),
        ],
    )
    def test_refuses_anything_but_two_different_bare_https_origins(
        self, healthy: Bench, origins: tuple[str, ...]
    ) -> None:
        """Exit 64, and no request is made."""
        result = smoke(healthy, *origins)

        assert result.code == 64
        assert "Usage:" in result.err
        assert not healthy.calls("curl")

    @pytest.mark.parametrize("attempts", ["0", "x", "-1", "101"])
    def test_refuses_a_retry_budget_that_is_not_1_to_100(
        self, healthy: Bench, attempts: str
    ) -> None:
        """A budget of zero would pass nothing and fail nothing."""
        result = smoke(healthy, APP, API, attempts=attempts)

        assert result.code == 64
        assert not healthy.calls("curl")

    def test_could_not_run_without_curl(self, bench: Bench, tmp_path: Path) -> None:
        """Exit 2 when curl is missing: a check that did not run never passes."""
        only = tmp_path / "only"
        only.mkdir()
        for name in ("bash", "mktemp", "rm", "grep", "sleep", "cat", "tr", "sed"):
            found = shutil.which(name)
            assert found is not None
            (only / name).symlink_to(found)

        result = bench.run(SCRIPT, APP, API, PATH=str(only))

        assert result.returncode == 2
        assert "curl" in result.stderr
