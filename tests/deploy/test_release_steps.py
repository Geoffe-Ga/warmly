"""The steps that change an environment (issue 61; ADR-0011; PRD §10).

Two steps write to an environment: the database migration and the API
deploy. Both go through `scripts/deploy/check-target.sh` first, which lets
production through only when the repository variable `production_enabled`
is exactly `true`. That is the third lock on production: the workflow's
plan and the job's condition are the first two, and the production
credentials live only in the GitHub `production` environment.

`python`, `docker` and `flyctl` are stand-ins that write down how they were
called; nothing here reaches a database, a registry or Fly.io.
"""

import pytest

from tests.deploy.conftest import Bench

TARGET = "scripts/deploy/check-target.sh"
MIGRATE = "scripts/deploy/migrate.sh"
DEPLOY_API = "scripts/deploy/deploy-api.sh"
COMMIT = "a" * 40
IMAGE_ID = "sha256:" + "ab" * 32
TOKEN = "FlyV1 fm2_not-a-real-token"
DATABASE_URL = "postgresql://warmly_admin.ref@pooler.example:5432/postgres"
ISSUER = "https://abcdefgh.supabase.co/auth/v1"
DEPLOY_SETTINGS = {
    "FLY_APP": "warmly-api-dev",
    "FLY_API_TOKEN": TOKEN,
    "IMAGE": f"warmly-api:{COMMIT}",
    "IMAGE_ID": IMAGE_ID,
    "WARMLY_AUTH_ISSUER": ISSUER,
}


class TestCheckTarget:
    """Development is always in reach; production only when switched on."""

    def test_development_is_always_in_reach(self, bench: Bench) -> None:
        """Every green merge to main deploys to development (AC-24)."""
        assert bench.run(TARGET, "development").returncode == 0

    def test_production_is_in_reach_when_switched_on(self, bench: Bench) -> None:
        """`production_enabled` = `true` lets production through."""
        result = bench.run(TARGET, "production", PRODUCTION_ENABLED="true")

        assert result.returncode == 0

    @pytest.mark.parametrize("value", [None, "", "True", "yes", "1"])
    def test_production_is_refused_unless_exactly_true(
        self, bench: Bench, value: str | None
    ) -> None:
        """Unset or misspelt means off: the lock fails closed."""
        settings = {} if value is None else {"PRODUCTION_ENABLED": value}

        result = bench.run(TARGET, "production", **settings)

        assert result.returncode == 1
        assert "production is switched off" in result.stderr

    @pytest.mark.parametrize(
        "arguments", [(), ("staging",), ("Production",), ("a", "b")]
    )
    def test_any_other_environment_is_wrong_usage(
        self, bench: Bench, arguments: tuple[str, ...]
    ) -> None:
        """There are exactly two environments and no staging (PRD §8)."""
        assert bench.run(TARGET, *arguments).returncode == 64


@pytest.fixture
def migrator(bench: Bench) -> Bench:
    """A bench whose `python` records the environment it was run in."""
    bench.tool("python", f'echo "WARMLY_ENV=${{WARMLY_ENV:-}}" >> "{bench.root}/env"')
    return bench


class TestMigrate:
    """Migrations run against the environment's database, production locked."""

    def test_development_migrates_with_production_settings(
        self, migrator: Bench
    ) -> None:
        """The runner checks the URL as production does: TLS, not local."""
        result = migrator.run(
            MIGRATE,
            "development",
            WARMLY_DATABASE_URL=DATABASE_URL,
            WARMLY_AUTH_ISSUER=ISSUER,
        )

        assert result.returncode == 0, result.stderr
        assert migrator.calls("python") == ["-m warmly.db.migrate"]
        env = (migrator.root / "env").read_text(encoding="utf-8")
        assert env.strip() == "WARMLY_ENV=production"

    def test_production_never_migrates_while_switched_off(
        self, migrator: Bench
    ) -> None:
        """Even with its credentials present, nothing runs (AC-24)."""
        result = migrator.run(
            MIGRATE,
            "production",
            WARMLY_DATABASE_URL=DATABASE_URL,
            WARMLY_AUTH_ISSUER=ISSUER,
        )

        assert result.returncode == 1
        assert not migrator.calls("python")

    def test_production_migrates_when_switched_on(self, migrator: Bench) -> None:
        """Switched on, production migrates like development."""
        result = migrator.run(
            MIGRATE,
            "production",
            WARMLY_DATABASE_URL=DATABASE_URL,
            WARMLY_AUTH_ISSUER=ISSUER,
            PRODUCTION_ENABLED="true",
        )

        assert result.returncode == 0
        assert migrator.calls("python") == ["-m warmly.db.migrate"]

    @pytest.mark.parametrize("missing", ["WARMLY_DATABASE_URL", "WARMLY_AUTH_ISSUER"])
    def test_could_not_run_without_its_settings(
        self, migrator: Bench, missing: str
    ) -> None:
        """Exit 2, naming the variable, never its value."""
        settings = {"WARMLY_DATABASE_URL": DATABASE_URL, "WARMLY_AUTH_ISSUER": ISSUER}
        del settings[missing]

        result = migrator.run(MIGRATE, "development", **settings)

        assert result.returncode == 2
        assert missing in result.stderr
        assert DATABASE_URL not in result.stdout + result.stderr
        assert not migrator.calls("python")

    def test_a_failed_migration_fails_the_step(self, migrator: Bench) -> None:
        """The deploy stops before the new API is released."""
        migrator.tool("python", "exit 1")

        result = migrator.run(
            MIGRATE,
            "development",
            WARMLY_DATABASE_URL=DATABASE_URL,
            WARMLY_AUTH_ISSUER=ISSUER,
        )

        assert result.returncode == 1


@pytest.fixture
def fly(bench: Bench) -> Bench:
    """A bench with `docker` (answering the built image's ID) and `flyctl`."""
    bench.tool(
        "docker",
        f'if [[ "$1" == image && "$2" == inspect ]]; then echo "{IMAGE_ID}"; fi',
    )
    bench.tool("flyctl")
    return bench


class TestDeployApi:
    """The image the build made is the image each environment runs."""

    def test_pushes_and_deploys_the_built_image_to_the_environment_s_app(
        self, fly: Bench
    ) -> None:
        """Same image ID, the app's own registry path, the app's own config."""
        result = fly.run(DEPLOY_API, "development", **DEPLOY_SETTINGS)

        assert result.returncode == 0, result.stderr
        remote = f"registry.fly.io/warmly-api-dev:{COMMIT}"
        assert fly.calls("docker") == [
            "image inspect --format {{.Id}} " + DEPLOY_SETTINGS["IMAGE"],
            f"tag {DEPLOY_SETTINGS['IMAGE']} {remote}",
            f"push {remote}",
        ]
        assert fly.calls("flyctl") == [
            "auth docker",
            "deploy --app warmly-api-dev --config deploy/fly/development.toml "
            f"--image {remote} --env WARMLY_AUTH_ISSUER={ISSUER}",
        ]

    def test_never_prints_or_passes_on_the_token(self, fly: Bench) -> None:
        """The token is read by flyctl from its environment, nowhere else."""
        result = fly.run(DEPLOY_API, "development", **DEPLOY_SETTINGS)

        assert TOKEN not in result.stdout + result.stderr
        assert all(TOKEN not in call for call in fly.calls("flyctl"))

    def test_refuses_an_image_the_build_did_not_make(self, fly: Bench) -> None:
        """Build once, promote the same artefact: a different ID stops it."""
        result = fly.run(
            DEPLOY_API,
            "development",
            **(DEPLOY_SETTINGS | {"IMAGE_ID": "sha256:" + "cd" * 32}),
        )

        assert result.returncode == 1
        assert "not the image the build made" in result.stderr
        assert not fly.calls("flyctl")

    def test_passes_the_creekmasons_settings_only_when_they_are_set(
        self, fly: Bench
    ) -> None:
        """Unset means the feature is off; empty ones are not passed either."""
        result = fly.run(
            DEPLOY_API,
            "development",
            **DEPLOY_SETTINGS,
            WARMLY_CLERK_ISSUER="https://clerk.example.com",
            WARMLY_CLERK_AUTHORIZED_PARTIES="https://dev.warmly.example",
            WARMLY_CLERK_REQUIRED_FEATURE="",
        )

        assert result.returncode == 0, result.stderr
        deploy = fly.calls("flyctl")[-1]
        assert "--env WARMLY_CLERK_ISSUER=https://clerk.example.com" in deploy
        assert (
            "--env WARMLY_CLERK_AUTHORIZED_PARTIES=https://dev.warmly.example" in deploy
        )
        assert "WARMLY_CLERK_REQUIRED_FEATURE" not in deploy

    def test_production_is_never_deployed_while_switched_off(self, fly: Bench) -> None:
        """Nothing is pushed and nothing is deployed (AC-24)."""
        result = fly.run(
            DEPLOY_API, "production", **(DEPLOY_SETTINGS | {"FLY_APP": "warmly-api"})
        )

        assert result.returncode == 1
        assert not fly.calls("docker")
        assert not fly.calls("flyctl")

    def test_production_uses_its_own_config(self, fly: Bench) -> None:
        """Switched on, production gets deploy/fly/production.toml."""
        result = fly.run(
            DEPLOY_API,
            "production",
            **(DEPLOY_SETTINGS | {"FLY_APP": "warmly-api"}),
            PRODUCTION_ENABLED="true",
        )

        assert result.returncode == 0, result.stderr
        assert "--config deploy/fly/production.toml" in fly.calls("flyctl")[-1]

    @pytest.mark.parametrize("missing", sorted(DEPLOY_SETTINGS))
    def test_could_not_run_without_its_settings(self, fly: Bench, missing: str) -> None:
        """Exit 2, naming what is missing, before anything is pushed."""
        settings = {k: v for k, v in DEPLOY_SETTINGS.items() if k != missing}

        result = fly.run(DEPLOY_API, "development", **settings)

        assert result.returncode == 2
        assert missing in result.stderr
        assert not fly.calls("flyctl")

    @pytest.mark.parametrize(
        ("name", "value"),
        [
            ("FLY_APP", "Warmly API"),
            ("FLY_APP", "../other"),
            ("IMAGE", "warmly-api:latest"),
            ("IMAGE", "warmly-api"),
        ],
    )
    def test_refuses_a_malformed_app_or_image(
        self, fly: Bench, name: str, value: str
    ) -> None:
        """The image is tagged with the commit; the app is a Fly app name."""
        result = fly.run(DEPLOY_API, "development", **(DEPLOY_SETTINGS | {name: value}))

        assert result.returncode == 2
        assert not fly.calls("flyctl")
