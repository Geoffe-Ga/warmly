"""What the Website may publish as the app (ADR-0020; PRD §10, AC-24).

Railway's Website service builds the app with `npm run build` and serves
`dist/`. That script ends with `scripts/deploy/verify-artefact.sh dist`,
so a build that is not a production build fails, and Railway publishes
nothing. The `e2e` build swaps in-memory doubles in for the account and AI
services (`npm run build:e2e`): published, it would let anyone "sign in" to
a pretend account whose keys live in the page.
"""

import json
from pathlib import Path

import pytest

from tests.deploy.conftest import ROOT, Bench

VERIFY = "scripts/deploy/verify-artefact.sh"
API = "https://api.warmly.example"
POLICY = (
    "default-src 'none'; script-src 'self'; "
    f"connect-src 'self' {API} https://clerk.example; frame-ancestors 'none'"
)
HEADERS = (
    f"# Generated\n/*\n  Content-Security-Policy: {POLICY}\n"
    "  X-Content-Type-Options: nosniff\n"
)
DOUBLE_MARKERS = ["warmly.fake.", "FAKE-KEY0", "Component gallery"]


def production_build(folder: Path, script: str = "console.log(1)") -> Path:
    """Write what a production build writes; return the folder."""
    (folder / "assets").mkdir(parents=True)
    (folder / "index.html").write_text("<!doctype html>", encoding="utf-8")
    (folder / "_headers").write_text(HEADERS, encoding="utf-8")
    (folder / "assets" / "index.js").write_text(script, encoding="utf-8")
    return folder


class TestVerifyArtefact:
    """Only a production build, with its headers and no doubles, passes."""

    def test_a_production_build_passes(self, bench: Bench) -> None:
        """The build the Website makes is accepted (AC-24)."""
        build = production_build(bench.root / "dist")

        result = bench.run(VERIFY, str(build))

        assert result.returncode == 0, result.stderr
        assert "may be published" in result.stdout

    def test_it_checks_the_api_origin_the_build_was_given(self, bench: Bench) -> None:
        """Railway gives the build VITE_API_ORIGIN; the policy must allow it."""
        build = production_build(bench.root / "dist")

        allowed = bench.run(VERIFY, str(build), VITE_API_ORIGIN=API)
        other = bench.run(VERIFY, str(build), VITE_API_ORIGIN="https://api.other")
        prefix = bench.run(VERIFY, str(build), VITE_API_ORIGIN="https://api.warmly.ex")

        assert allowed.returncode == 0, allowed.stderr
        assert other.returncode == 1
        assert "VITE_API_ORIGIN" in other.stderr
        assert prefix.returncode == 1

    @pytest.mark.parametrize("marker", DOUBLE_MARKERS)
    def test_a_build_holding_a_test_double_is_refused(
        self, bench: Bench, marker: str
    ) -> None:
        """An `e2e` build can never be published (AC-24)."""
        build = production_build(bench.root / "dist", f"const key = '{marker}';")

        result = bench.run(VERIFY, str(build))

        assert result.returncode == 1
        assert "test double" in result.stderr

    @pytest.mark.parametrize("missing", ["_headers", "index.html"])
    def test_a_build_without_its_files_is_refused(
        self, bench: Bench, missing: str
    ) -> None:
        """Only a production build writes `_headers`."""
        build = production_build(bench.root / "dist")
        (build / missing).unlink()

        result = bench.run(VERIFY, str(build))

        assert result.returncode == 1
        assert missing in result.stderr

    def test_a_build_with_source_maps_is_refused(self, bench: Bench) -> None:
        """Maps carry every module's source; none is published."""
        build = production_build(bench.root / "dist")
        (build / "assets" / "index.js.map").write_text("{}", encoding="utf-8")

        result = bench.run(VERIFY, str(build))

        assert result.returncode == 1
        assert "source map" in result.stderr

    @pytest.mark.parametrize(
        "headers",
        [
            "/*\n  X-Content-Type-Options: nosniff\n",
            "/*\n  Content-Security-Policy: default-src 'none'\n",
        ],
    )
    def test_headers_without_the_policy_are_refused(
        self, bench: Bench, headers: str
    ) -> None:
        """The host must send the policy, framing forbidden (SEC-007)."""
        build = production_build(bench.root / "dist")
        (build / "_headers").write_text(headers, encoding="utf-8")

        result = bench.run(VERIFY, str(build))

        assert result.returncode == 1
        assert "Content Security Policy" in result.stderr

    def test_a_missing_folder_could_not_be_checked(self, bench: Bench) -> None:
        """Nothing to check is not a pass."""
        result = bench.run(VERIFY, str(bench.root / "nowhere"))

        assert result.returncode == 2

    def test_wrong_usage(self, bench: Bench) -> None:
        """One folder, exactly."""
        assert bench.run(VERIFY).returncode == 64


def test_the_build_script_checks_what_it_built() -> None:
    """`npm run build` is what Railway runs; it ends with the check on dist/."""
    scripts = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["scripts"]

    assert scripts["build"] == (
        "npm run type-check && vite build && scripts/deploy/verify-artefact.sh dist"
    )
