"""The shape of the deploy pipeline (issue 61; ADR-0011; PRD §10; AC-24).

These tests read `.github/workflows/deploy.yml`, the reusable
`deploy-environment.yml`, the API's Dockerfile and its Fly settings, and
hold them to the promises in ADR-0011 and docs/runbooks/environments.md:

- Warmly has one environment, production (amended 2026-12-11); there is
  no development deploy;
- a merge to main that CI passed deploys to production only when the
  repository variable `production_enabled` is switched on, and only
  through the Release Gate, and is smoke checked there;
- the database is backed up, encrypted, before every migration; it
  migrates before the API is released, and the API is released before the
  app is published;
- secrets are read only by jobs that name their GitHub environment, and
  never written into a shell command;
- every action is pinned by commit, and an e2e build is never made here.
"""

import re
import tomllib
from pathlib import Path
from typing import Any

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = ROOT / ".github" / "workflows"
DEPLOY = WORKFLOWS / "deploy.yml"
ENVIRONMENT = WORKFLOWS / "deploy-environment.yml"
CI = WORKFLOWS / "ci.yml"
MANIFEST = ROOT / "release" / "required-checks.yml"
IMAGE_JOB = "API Image (Docker build)"
DOCKERFILE = ROOT / "deploy" / "api" / "Dockerfile"
FLY_SETTINGS = [ROOT / "deploy" / "fly" / "production.toml"]
PINNED = re.compile(r"^[\w.-]+/[\w.-]+(/[\w./-]+)?@[0-9a-f]{40}$")
DEPLOYING = "needs.plan.outputs.deploy == 'true'"


def load(path: Path) -> dict[Any, Any]:
    """Read one workflow."""
    loaded = yaml.safe_load(path.read_text(encoding="utf-8"))
    assert isinstance(loaded, dict)
    return loaded


def triggers(workflow: dict[Any, Any]) -> dict[str, Any]:
    """A workflow's `on:` table (YAML 1.1 reads the bare key `on` as true)."""
    table = workflow.get("on", workflow.get(True))
    assert isinstance(table, dict)
    return table


def needs(job: dict[str, Any]) -> list[str]:
    """The jobs a job waits for, as a list."""
    waits = job.get("needs", [])
    return [waits] if isinstance(waits, str) else list(waits)


def steps(job: dict[str, Any]) -> list[dict[str, Any]]:
    """A job's steps."""
    return list(job.get("steps", []))


def step_index(job: dict[str, Any], fragment: str) -> int:
    """Where in a job the first step whose command mentions `fragment` is."""
    for index, step in enumerate(steps(job)):
        if fragment in str(step.get("run", "")) or fragment in str(
            step.get("uses", "")
        ):
            return index
    pytest.fail(f"no step mentions {fragment}")


@pytest.fixture(scope="module")
def deploy() -> dict[Any, Any]:
    """The deploy workflow."""
    return load(DEPLOY)


@pytest.fixture(scope="module")
def environment() -> dict[Any, Any]:
    """The reusable workflow that deploys one environment."""
    return load(ENVIRONMENT)


class TestWhenItRuns:
    """A deploy follows CI on main, or is started by hand."""

    def test_follows_ci_finishing_on_main(self, deploy: dict[Any, Any]) -> None:
        """A merge to main that CI passed can deploy (AC-24)."""
        run = triggers(deploy)["workflow_run"]
        assert run["workflows"] == ["CI"]
        assert run["types"] == ["completed"]
        assert run["branches"] == ["main"]

    def test_can_be_started_by_hand(self, deploy: dict[Any, Any]) -> None:
        """A first deploy or a redeploy needs no new commit."""
        assert "workflow_dispatch" in triggers(deploy)

    def test_never_runs_for_a_pull_request(self, deploy: dict[Any, Any]) -> None:
        """A pull request's code never reaches an environment."""
        assert not {"pull_request", "pull_request_target", "push"} & set(
            triggers(deploy)
        )

    def test_one_deploy_at_a_time_and_none_cut_short(
        self, deploy: dict[Any, Any]
    ) -> None:
        """A migration half done is never cancelled by a newer run."""
        assert deploy["concurrency"]["cancel-in-progress"] is False

    def test_the_plan_decides_whether_to_deploy(self, deploy: dict[Any, Any]) -> None:
        """The tested plan script decides, not inline expressions."""
        plan = deploy["jobs"]["plan"]
        assert (
            "./scripts/deploy/plan.sh"
            in steps(plan)[step_index(plan, "plan.sh")]["run"]
        )
        assert set(plan["outputs"]) == {"deploy", "sha"}

    def test_the_plan_is_told_about_the_ci_run(self, deploy: dict[Any, Any]) -> None:
        """The plan sees the run's event and head repository.

        So a pull request from a branch named main is refused.
        """
        plan = deploy["jobs"]["plan"]
        settings = steps(plan)[step_index(plan, "plan.sh")]["env"]
        assert settings["RUN_EVENT"] == "${{ github.event.workflow_run.event }}"
        assert settings["RUN_HEAD_REPOSITORY"] == (
            "${{ github.event.workflow_run.head_repository.full_name }}"
        )
        assert settings["PRODUCTION_ENABLED"] == "${{ vars.production_enabled }}"


class TestTheOrder:
    """Plan, then the build and the gate, then production."""

    def test_there_is_no_development_deploy(self, deploy: dict[Any, Any]) -> None:
        """Production is the one environment for now (ADR-0011, 2026-12-11)."""
        assert set(deploy["jobs"]) == {
            "plan",
            "build",
            "release-gate",
            "production",
            "rollback-or-halt",
        }
        text = DEPLOY.read_text(encoding="utf-8") + ENVIRONMENT.read_text(
            encoding="utf-8"
        )
        assert "environment: development" not in text

    def test_the_build_and_the_gate_follow_the_plan(
        self, deploy: dict[Any, Any]
    ) -> None:
        """Neither waits for the other, so a failing gate stops before deploying."""
        assert needs(deploy["jobs"]["build"]) == ["plan"]
        assert needs(deploy["jobs"]["release-gate"]) == ["plan"]

    def test_production_waits_for_the_gate(self, deploy: dict[Any, Any]) -> None:
        """The production deploy depends on the Release Gate for its commit (#63)."""
        production = deploy["jobs"]["production"]
        assert "release-gate" in needs(production)
        assert "build" in needs(production)

    def test_the_gate_reads_the_commit_being_deployed(
        self, deploy: dict[Any, Any]
    ) -> None:
        """The gate checks the same commit, against the same manifest as CI."""
        gate = deploy["jobs"]["release-gate"]
        fetch = steps(gate)[step_index(gate, "check-runs")]
        assert fetch["env"]["COMMIT"] == "${{ needs.plan.outputs.sha }}"
        evaluate = steps(gate)[step_index(gate, "scripts.release.gate")]["run"]
        assert "--manifest release/required-checks.yml" in evaluate

    @pytest.mark.parametrize(
        "job", ["build", "release-gate", "production", "rollback-or-halt"]
    )
    def test_jobs_after_the_plan_run_only_when_it_deploys(
        self, deploy: dict[Any, Any], job: str
    ) -> None:
        """The plan deploys only a green main with production_enabled "true"."""
        assert DEPLOYING in deploy["jobs"][job]["if"]

    def test_a_failed_production_deploy_halts(self, deploy: dict[Any, Any]) -> None:
        """Until #64 decides rollback, a failure stops the run and changes nothing."""
        halt = deploy["jobs"]["rollback-or-halt"]
        assert halt["if"].startswith("failure()")
        assert "production" in needs(halt)
        assert halt["permissions"] == {}
        assert "exit 1" in steps(halt)[-1]["run"]

    def test_production_uses_the_environment_deploy(
        self, deploy: dict[Any, Any]
    ) -> None:
        """Production runs the steps in deploy-environment.yml."""
        call = deploy["jobs"]["production"]
        assert call["uses"] == "./.github/workflows/deploy-environment.yml"
        assert call["with"]["environment"] == "production"
        assert call["with"]["image-id"] == "${{ needs.build.outputs.image-id }}"
        assert "secrets" not in call


class TestOneEnvironment:
    """Back up, migrate, release the API, publish the app, then smoke check."""

    def test_is_called_not_triggered(self, environment: dict[Any, Any]) -> None:
        """It runs only as part of deploy.yml."""
        assert set(triggers(environment)) == {"workflow_call"}

    def test_reads_its_own_github_environment(
        self, environment: dict[Any, Any]
    ) -> None:
        """Only this job can read the environment's secrets."""
        assert (
            environment["jobs"]["deploy"]["environment"]["name"]
            == "${{ inputs.environment }}"
        )

    def test_migrates_then_releases_the_api_then_publishes_the_app(
        self, environment: dict[Any, Any]
    ) -> None:
        """Forward-only migrations land before the API that needs them (ADR-0002)."""
        job = environment["jobs"]["deploy"]
        order = [
            step_index(job, "check-target.sh"),
            step_index(job, "backup-database.sh"),
            step_index(job, "actions/upload-artifact"),
            step_index(job, "migrate.sh"),
            step_index(job, "deploy-api.sh"),
            step_index(job, "build-frontend.sh"),
            step_index(job, "cloudflare/wrangler-action"),
        ]
        assert order == sorted(order)

    def test_checks_the_target_again_before_publishing(
        self, environment: dict[Any, Any]
    ) -> None:
        """The app is published only after a last check of the target."""
        job = environment["jobs"]["deploy"]
        publish = step_index(job, "cloudflare/wrangler-action")
        checks = [
            i
            for i, step in enumerate(steps(job))
            if "check-target.sh" in str(step.get("run", ""))
        ]
        assert any(step_index(job, "build-frontend.sh") < i < publish for i in checks)
        assert job["env"]["PRODUCTION_ENABLED"] == "${{ vars.production_enabled }}"

    def test_migrates_with_the_migration_credentials(
        self, environment: dict[Any, Any]
    ) -> None:
        """The admin URL is used to migrate; the API runs as its own login role."""
        job = environment["jobs"]["deploy"]
        migrate = steps(job)[step_index(job, "migrate.sh")]
        assert (
            migrate["env"]["WARMLY_DATABASE_URL"]
            == "${{ secrets.WARMLY_MIGRATION_DATABASE_URL }}"
        )

    def test_backs_up_with_the_migration_credentials_and_its_own_key(
        self, environment: dict[Any, Any]
    ) -> None:
        """The backup reads as the migration does and is encrypted with its key."""
        job = environment["jobs"]["deploy"]
        backup = steps(job)[step_index(job, "backup-database.sh")]
        assert backup["env"]["WARMLY_DATABASE_URL"] == (
            "${{ secrets.WARMLY_MIGRATION_DATABASE_URL }}"
        )
        assert backup["env"]["WARMLY_BACKUP_PASSPHRASE"] == (
            "${{ secrets.WARMLY_BACKUP_PASSPHRASE }}"
        )

    def test_keeps_the_backup_before_migrating(
        self, environment: dict[Any, Any]
    ) -> None:
        """The encrypted backup is stored, or the migration does not run."""
        job = environment["jobs"]["deploy"]
        backup = steps(job)[step_index(job, "backup-database.sh")]
        upload = steps(job)[step_index(job, "actions/upload-artifact")]["with"]
        assert backup["run"].split()[-1] == upload["path"]
        assert upload["if-no-files-found"] == "error"
        assert upload["retention-days"] == 90
        assert "${{ inputs.sha }}" in upload["name"]

    def test_the_app_reaches_the_api_through_its_own_origin(
        self, environment: dict[Any, Any]
    ) -> None:
        """The Pages proxy keeps the API on the app's own origin."""
        job = environment["jobs"]["deploy"]
        build = steps(job)[step_index(job, "build-frontend.sh")]
        assert build["env"]["VITE_API_ORIGIN"] == "${{ vars.WARMLY_ORIGIN }}"

    def test_the_proxy_is_published_with_the_app(
        self, environment: dict[Any, Any]
    ) -> None:
        """Wrangler runs where the functions/ folder is, so /v1/* is proxied."""
        job = environment["jobs"]["deploy"]
        publish = steps(job)[step_index(job, "cloudflare/wrangler-action")]["with"]
        assert publish["workingDirectory"] == "deploy/pages"
        assert "pages deploy ../../dist" in publish["command"]
        assert (
            ROOT / "deploy" / "pages" / "functions" / "v1" / "[[path]].ts"
        ).is_file()

    def test_smoke_checks_the_environment_it_deployed(
        self, environment: dict[Any, Any]
    ) -> None:
        """The smoke check waits for the deploy and is given no secrets."""
        smoke = environment["jobs"]["smoke"]
        assert needs(smoke) == ["deploy"]
        assert "environment" not in smoke
        check = steps(smoke)[step_index(smoke, "smoke.sh")]
        assert check["env"] == {"ORIGIN": "${{ needs.deploy.outputs.origin }}"}

    @pytest.mark.parametrize(
        "name",
        [
            "VITE_CLERK_FRONTEND_API",
            "VITE_CLERK_PUBLISHABLE_KEY",
            "VITE_CREEKMASONS_ACCOUNT_URL",
            "WARMLY_CLERK_ISSUER",
            "WARMLY_CLERK_AUTHORIZED_PARTIES",
            "WARMLY_CLERK_REQUIRED_FEATURE",
        ],
    )
    def test_passes_the_optional_sign_in_settings(
        self, environment: dict[Any, Any], name: str
    ) -> None:
        """The Creekmasons sign-in settings reach the build and the API when set."""
        assert f"${{{{ vars.{name} }}}}" in ENVIRONMENT.read_text(encoding="utf-8")


class TestSecretsAndActions:
    """Secrets stay in environments and out of shells; actions are pinned."""

    @pytest.mark.parametrize("path", [DEPLOY, ENVIRONMENT])
    def test_every_action_is_pinned_by_commit(self, path: Path) -> None:
        """A moved tag cannot change what runs."""
        for job in load(path)["jobs"].values():
            for step in steps(job):
                if "uses" in step:
                    assert PINNED.match(step["uses"]), step["uses"]

    @pytest.mark.parametrize("path", [DEPLOY, ENVIRONMENT])
    def test_no_secret_is_written_into_a_command(self, path: Path) -> None:
        """Secrets reach a command only through its environment, never its text."""
        for job in load(path)["jobs"].values():
            for step in steps(job):
                assert "secrets." not in str(step.get("run", ""))

    @pytest.mark.parametrize("path", [DEPLOY, ENVIRONMENT])
    def test_only_environment_jobs_read_secrets(self, path: Path) -> None:
        """A job that reads a secret names its GitHub environment."""
        for name, job in load(path)["jobs"].items():
            if "secrets." in yaml.safe_dump(job):
                assert "environment" in job, name

    @pytest.mark.parametrize("path", [DEPLOY, ENVIRONMENT])
    def test_no_secrets_are_inherited(self, path: Path) -> None:
        """The reusable workflow reads its own environment, not the caller's secrets."""
        assert "secrets: inherit" not in path.read_text(encoding="utf-8")

    @pytest.mark.parametrize("path", [DEPLOY, ENVIRONMENT])
    def test_permissions_start_at_nothing(self, path: Path) -> None:
        """Each job asks for what it needs and no more."""
        assert load(path)["permissions"] == {}

    @pytest.mark.parametrize("path", [DEPLOY, ENVIRONMENT])
    def test_checkouts_keep_no_credentials(self, path: Path) -> None:
        """No later step can push with the checkout's token."""
        for job in load(path)["jobs"].values():
            for step in steps(job):
                if str(step.get("uses", "")).startswith("actions/checkout@"):
                    assert step["with"]["persist-credentials"] is False

    @pytest.mark.parametrize("path", [DEPLOY, ENVIRONMENT])
    def test_never_builds_for_e2e(self, path: Path) -> None:
        """A build with test doubles in it is never made by the deploy (AC-24)."""
        text = path.read_text(encoding="utf-8")
        assert "--mode e2e" not in text
        assert "build:e2e" not in text


class TestTheApiImage:
    """The image runs the API in production mode, as a plain user."""

    def test_the_base_image_is_pinned_by_digest(self) -> None:
        """A rebuilt tag cannot change what is deployed."""
        base = next(
            line
            for line in DOCKERFILE.read_text(encoding="utf-8").splitlines()
            if line.startswith("FROM ")
        )
        assert re.search(r"@sha256:[0-9a-f]{64}$", base)

    def test_installs_only_hashed_dependencies(self) -> None:
        """The image gets the locked runtime dependencies and nothing else."""
        assert "--require-hashes" in DOCKERFILE.read_text(encoding="utf-8")

    def test_runs_as_a_plain_user(self) -> None:
        """The API never runs as root."""
        users = [
            line
            for line in DOCKERFILE.read_text(encoding="utf-8").splitlines()
            if line.startswith("USER ")
        ]
        assert users
        assert users[-1] != "USER root"
        assert users[-1] != "USER 0"

    def test_runs_in_production_mode(self) -> None:
        """Every deployed API refuses unsafe settings (warmly/config.py)."""
        assert "WARMLY_ENV=production" in DOCKERFILE.read_text(encoding="utf-8")

    @pytest.mark.parametrize("path", FLY_SETTINGS, ids=lambda path: path.stem)
    def test_each_fly_app_runs_in_production_mode(self, path: Path) -> None:
        """The API refuses unsafe settings, as production must."""
        settings = tomllib.loads(path.read_text(encoding="utf-8"))
        assert settings["env"]["WARMLY_ENV"] == "production"
        assert "app" not in settings

    @pytest.mark.parametrize("path", FLY_SETTINGS, ids=lambda path: path.stem)
    def test_each_fly_app_checks_the_api_is_alive(self, path: Path) -> None:
        """Fly.io routes only to a machine whose health check passes."""
        service = tomllib.loads(path.read_text(encoding="utf-8"))["http_service"]
        assert service["internal_port"] == 8080
        assert service["force_https"] is True
        assert [check["path"] for check in service["checks"]] == ["/v1/health"]


class TestTheImageIsBuiltBeforeMerge:
    """Every pull request builds the API image, so main is never its first build."""

    @pytest.fixture(scope="class")
    def job(self) -> dict[str, Any]:
        """The CI job that builds the image."""
        jobs = load(CI)["jobs"]
        found = [job for job in jobs.values() if job.get("name") == IMAGE_JOB]
        assert len(found) == 1
        job: dict[str, Any] = found[0]
        return job

    def test_builds_the_dockerfile_the_deploy_uses(self, job: dict[str, Any]) -> None:
        """The check builds deploy/api/Dockerfile from the repository root."""
        commands = " ".join(step.get("run", "") for step in steps(job))
        assert "docker build" in commands
        assert "-f deploy/api/Dockerfile" in commands

    def test_pushes_nothing_and_reads_no_secrets(self, job: dict[str, Any]) -> None:
        """It only builds: no registry, no token, no environment."""
        text = yaml.safe_dump(job)
        assert "docker push" not in text
        assert "--push" not in text
        assert "secrets." not in text
        assert "environment" not in job

    def test_checks_the_image_runs_as_a_plain_user(self, job: dict[str, Any]) -> None:
        """The built image, not only the Dockerfile's text, is not root."""
        commands = " ".join(step.get("run", "") for step in steps(job))
        assert "Config.User" in commands

    def test_pins_its_actions_by_commit(self, job: dict[str, Any]) -> None:
        """A moved tag cannot change what runs."""
        for step in steps(job):
            if "uses" in step:
                assert PINNED.match(step["uses"].split(" ")[0])

    def test_is_a_required_check(self) -> None:
        """A broken image blocks a release, as a failing test does."""
        checks = load(MANIFEST)["checks"]
        assert any(check["job"] == IMAGE_JOB for check in checks)
