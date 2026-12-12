"""The API image and what decides how Railway builds it (ADR-0020).

Railway builds the API from ``deploy/api/Dockerfile`` (the service variable
``RAILWAY_DOCKERFILE_PATH``) and the Website with Railpack. Nothing else in
the repository may change that, and the image must carry what its two
commands need, run as a plain user and start through the entrypoint that
drops the release secrets.
"""

import re

import yaml

from tests.deploy.conftest import ROOT

DOCKERFILE = ROOT / "deploy" / "api" / "Dockerfile"


def _instructions() -> list[str]:
    """The Dockerfile's instructions, comments and blank lines left out."""
    lines = DOCKERFILE.read_text(encoding="utf-8").splitlines()
    return [line for line in lines if line.strip() and not line.startswith("#")]


def test_no_file_at_the_root_decides_how_railway_builds() -> None:
    """A root Dockerfile would make the Website build with Docker too.

    Railway's config-as-code files are not used: ``railway.json`` and
    ``railway.toml`` stop working on 2027-01-01, and the settings live in
    one table in docs/runbooks/railway.md instead. Railpack's own file is
    ``deploy/website/railpack.json``, named by a service variable, so it
    applies to the Website alone.
    """
    for name in (
        "Dockerfile",
        "railway.json",
        "railway.toml",
        ".railway",
        "nixpacks.toml",
        "railpack.json",
    ):
        assert not (ROOT / name).exists(), name


def test_the_base_image_is_pinned_by_digest() -> None:
    """A tag can move; a digest cannot."""
    base = next(line for line in _instructions() if line.startswith("FROM "))

    assert re.fullmatch(r"FROM python:3\.13\.\d+-slim@sha256:[0-9a-f]{64}", base)


def test_dependencies_are_installed_by_hash_only() -> None:
    """The same checked wheels as CI, nothing resolved at build time."""
    assert (
        "RUN pip install --require-hashes --no-deps -r requirements.txt"
        in _instructions()
    )


def test_the_image_holds_the_api_and_the_migrations_and_nothing_else() -> None:
    """The pre-deploy step applies migrations from the image itself."""
    copies = [line for line in _instructions() if line.startswith("COPY ")]

    assert copies == [
        "COPY requirements.txt ./",
        "COPY warmly/ ./warmly/",
        "COPY supabase/migrations/ ./supabase/migrations/",
    ]


def test_it_runs_as_a_plain_user_in_production_mode() -> None:
    """No root, and a missing or unsafe setting stops the process."""
    instructions = _instructions()

    assert "USER 10001" in instructions
    assert "ENV WARMLY_ENV=production \\" in instructions


def test_it_starts_through_the_entrypoint_that_drops_the_release_secrets() -> None:
    """The start command is the image's own, never a setting typed elsewhere."""
    assert _instructions()[-1] == 'CMD ["python", "-m", "warmly.entrypoint"]'


def test_ci_builds_and_checks_the_image_on_every_pull_request() -> None:
    """The image job always runs, and the release gate waits for it."""
    workflow = yaml.safe_load(
        (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    )
    job = workflow["jobs"]["api-image"]
    run = "\n".join(step.get("run", "") for step in job["steps"])

    assert job["name"] == "API Image (Docker build)"
    assert "if" not in job
    assert "docker build --pull -f deploy/api/Dockerfile" in run
    assert "python -m warmly.db.release" in run
    assert "api-image" in workflow["jobs"]["release-gate"]["needs"]
