"""What may be published as the app (issue 61; ADR-0011; PRD §10).

`scripts/deploy/build-frontend.sh` makes the production build the deploy
publishes, and `scripts/deploy/verify-artefact.sh` refuses anything that is
not one. The `e2e` build swaps in-memory doubles in for the account and
AI services (`npm run build:e2e`): published, it would let anyone "sign
in" to a pretend account whose keys live in the page. So a build holding a
double, a build without the host's headers file, and a build with source
maps are all refused, and the deploy never gets to publish them.

`npx` is a stand-in that writes the files a build would.
"""

from pathlib import Path

import pytest

from tests.deploy.conftest import Bench

BUILD = "scripts/deploy/build-frontend.sh"
VERIFY = "scripts/deploy/verify-artefact.sh"
ROUTES = '{\n  "version": 1,\n  "include": [\n    "/v1/*"\n  ],\n  "exclude": []\n}\n'
HEADERS = (
    "# Generated\n/*\n"
    "  Content-Security-Policy: default-src 'none'; frame-ancestors 'none'\n"
    "  X-Content-Type-Options: nosniff\n"
)
DOUBLE_MARKERS = ["warmly.fake.", "FAKE-KEY0", "Component gallery"]
CONFIGURED = {
    "VITE_SUPABASE_URL": "https://abcdefgh.supabase.co",
    "VITE_SUPABASE_PUBLISHABLE_KEY": "sb_publishable_synthetic",
    "VITE_API_ORIGIN": "https://dev.warmly.example",
}


def production_build(folder: Path, script: str = "console.log(1)") -> None:
    """Write what a production build writes, with a source map."""
    (folder / "assets").mkdir(parents=True)
    (folder / "index.html").write_text("<!doctype html>", encoding="utf-8")
    (folder / "_headers").write_text(HEADERS, encoding="utf-8")
    (folder / "_routes.json").write_text(ROUTES, encoding="utf-8")
    (folder / "assets" / "index.js").write_text(script, encoding="utf-8")
    # A map carries the source of every module, the doubles' names included.
    (folder / "assets" / "index.js.map").write_text(
        '{"sourcesContent":["warmly.fake."]}', encoding="utf-8"
    )


# The stand-in for `npx vite build ... --outDir <dir>`: writes a production
# build into the folder named after --outDir, as Vite would.
NPX_BUILD = r"""
out=""
while [[ $# -gt 0 ]]; do
    [[ "$1" == "--outDir" ]] && out="$2"
    shift
done
mkdir -p "$out/assets"
printf '<!doctype html>' > "$out/index.html"
cp "$(dirname "$0")/../headers" "$out/_headers"
cp "$(dirname "$0")/../routes" "$out/_routes.json"
printf 'console.log(1)' > "$out/assets/index.js"
printf '{"sourcesContent":["warmly.fake."]}' > "$out/assets/index.js.map"
"""


@pytest.fixture
def builder(bench: Bench) -> Bench:
    """A bench whose `npx` writes a production build."""
    (bench.root / "headers").write_text(HEADERS, encoding="utf-8")
    (bench.root / "routes").write_text(ROUTES, encoding="utf-8")
    bench.tool("npx", NPX_BUILD)
    return bench


class TestVerifyArtefact:
    """Only a production build, with its host files and no doubles, passes."""

    def test_a_production_build_without_maps_passes(self, bench: Bench) -> None:
        """The build the deploy makes is accepted (AC-24)."""
        build = bench.root / "dist"
        production_build(build)
        (build / "assets" / "index.js.map").unlink()

        result = bench.run(VERIFY, str(build))

        assert result.returncode == 0, result.stderr

    @pytest.mark.parametrize("marker", DOUBLE_MARKERS)
    def test_a_build_holding_a_test_double_is_refused(
        self, bench: Bench, marker: str
    ) -> None:
        """An `e2e` build can never be published (AC-24)."""
        build = bench.root / "dist"
        production_build(build, script=f"const key = '{marker}';")
        (build / "assets" / "index.js.map").unlink()

        result = bench.run(VERIFY, str(build))

        assert result.returncode == 1
        assert "test double" in result.stderr

    @pytest.mark.parametrize("missing", ["_headers", "_routes.json", "index.html"])
    def test_a_build_without_the_host_files_is_refused(
        self, bench: Bench, missing: str
    ) -> None:
        """Only a production build has them, so their absence means another mode."""
        build = bench.root / "dist"
        production_build(build)
        (build / "assets" / "index.js.map").unlink()
        (build / missing).unlink()

        result = bench.run(VERIFY, str(build))

        assert result.returncode == 1
        assert missing in result.stderr

    def test_a_build_with_source_maps_is_refused(self, bench: Bench) -> None:
        """Maps carry every module's source; none is published."""
        build = bench.root / "dist"
        production_build(build)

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
        build = bench.root / "dist"
        production_build(build)
        (build / "assets" / "index.js.map").unlink()
        (build / "_headers").write_text(headers, encoding="utf-8")

        result = bench.run(VERIFY, str(build))

        assert result.returncode == 1

    @pytest.mark.parametrize(
        "routes",
        [
            '{"version":1,"include":["/*"],"exclude":[]}',
            '{"version":1,"include":["/v1/*","/admin/*"],"exclude":[]}',
            "",
        ],
    )
    def test_routes_that_run_code_beyond_the_api_are_refused(
        self, bench: Bench, routes: str
    ) -> None:
        """Only /v1/* may reach the proxy; everything else is a static file."""
        build = bench.root / "dist"
        production_build(build)
        (build / "assets" / "index.js.map").unlink()
        (build / "_routes.json").write_text(routes, encoding="utf-8")

        result = bench.run(VERIFY, str(build))

        assert result.returncode == 1
        assert "_routes.json" in result.stderr

    @pytest.mark.parametrize("arguments", [(), ("a", "b")])
    def test_wrong_usage_exits_64(
        self, bench: Bench, arguments: tuple[str, ...]
    ) -> None:
        """One folder, no more and no fewer."""
        assert bench.run(VERIFY, *arguments).returncode == 64

    def test_a_missing_folder_could_not_be_checked(self, bench: Bench) -> None:
        """Exit 2: a check that did not run never passes."""
        result = bench.run(VERIFY, str(bench.root / "nowhere"))

        assert result.returncode == 2


class TestBuildFrontend:
    """The deploy's build is always a production build, configured, then checked."""

    def test_builds_in_production_mode_removes_maps_and_verifies(
        self, builder: Bench
    ) -> None:
        """The mode is fixed by the script, never taken from outside (AC-24)."""
        out = builder.root / "dist"

        result = builder.run(BUILD, str(out), **CONFIGURED)

        assert result.returncode == 0, result.stderr
        assert builder.calls("npx") == [
            f"vite build --mode production --outDir {out} --emptyOutDir"
        ]
        assert not list(out.rglob("*.map"))
        assert (out / "_headers").is_file()

    def test_a_build_that_turns_out_to_hold_a_double_is_refused(
        self, builder: Bench
    ) -> None:
        """Whatever went wrong inside the build, the check after it catches it."""
        builder.tool(
            "npx",
            NPX_BUILD + "printf 'FAKE-KEY0' > \"$out/assets/index.js\"\n",
        )

        result = builder.run(BUILD, str(builder.root / "dist"), **CONFIGURED)

        assert result.returncode == 1
        assert "test double" in result.stderr

    @pytest.mark.parametrize("missing", sorted(CONFIGURED))
    def test_an_unconfigured_build_is_refused_before_building(
        self, builder: Bench, missing: str
    ) -> None:
        """Without them the app says accounts are unavailable; never publish that."""
        settings = {k: v for k, v in CONFIGURED.items() if k != missing}

        result = builder.run(BUILD, str(builder.root / "dist"), **settings)

        assert result.returncode == 2
        assert missing in result.stderr
        assert not builder.calls("npx")

    @pytest.mark.parametrize(
        "key",
        [
            "sb_secret_abc123",
            "eyJ-a-legacy-service-role-key",
            "anything-else",
        ],
    )
    def test_refuses_any_key_but_a_publishable_one(
        self, builder: Bench, key: str
    ) -> None:
        """Every VITE_ value ships to the browser, so no secret key may go in."""
        result = builder.run(
            BUILD,
            str(builder.root / "dist"),
            **(CONFIGURED | {"VITE_SUPABASE_PUBLISHABLE_KEY": key}),
        )

        assert result.returncode == 2
        assert key not in result.stdout + result.stderr
        assert not builder.calls("npx")

    @pytest.mark.parametrize(
        ("name", "value"),
        [
            ("VITE_API_ORIGIN", "http://dev.warmly.example"),
            ("VITE_API_ORIGIN", "https://dev.warmly.example/"),
            ("VITE_API_ORIGIN", "https://warmly-api.fly.dev/v1"),
            ("VITE_SUPABASE_URL", "http://abcdefgh.supabase.co"),
            ("VITE_SUPABASE_URL", "https://abcdefgh.supabase.co/auth/v1"),
        ],
    )
    def test_refuses_an_origin_that_is_not_bare_https(
        self, builder: Bench, name: str, value: str
    ) -> None:
        """The policy would refuse it too; better to stop before building."""
        result = builder.run(
            BUILD, str(builder.root / "dist"), **(CONFIGURED | {name: value})
        )

        assert result.returncode == 2
        assert name in result.stderr

    def test_wrong_usage_exits_64(self, builder: Bench) -> None:
        """One output folder."""
        assert builder.run(BUILD, **CONFIGURED).returncode == 64
