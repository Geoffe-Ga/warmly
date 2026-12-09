"""What the pipeline deploys, and where: `scripts/deploy/plan.sh` (issue 61).

The deploy workflow's first job asks this script whether to deploy at all,
which commit, and whether production is in reach. Every later job follows
its answer, so the order of the gates is decided here and tested here,
not checked by hand (ADR-0011; PRD §10).

The rules:

- Deploy only a commit on this repository's `main`: after CI on a push to
  `main` has succeeded, or when someone starts the workflow on `main`.
  Never for a pull request, a fork or another branch.
- Production is in reach only when the repository variable
  `production_enabled` is exactly `true`. Anything else, including unset,
  `True` or `yes`, keeps it off.
"""

import pytest

from tests.deploy.conftest import Bench

SCRIPT = "scripts/deploy/plan.sh"
REPOSITORY = "Geoffe-Ga/warmly"
COMMIT = "a" * 40
OTHER_COMMIT = "b" * 40

GREEN_PUSH_TO_MAIN = {
    "EVENT_NAME": "workflow_run",
    "RUN_EVENT": "push",
    "RUN_CONCLUSION": "success",
    "RUN_HEAD_BRANCH": "main",
    "RUN_HEAD_REPOSITORY": REPOSITORY,
    "RUN_HEAD_SHA": COMMIT,
    "REPOSITORY": REPOSITORY,
    "REF": "refs/heads/main",
    "SHA": OTHER_COMMIT,
}

DISPATCH_ON_MAIN = {
    "EVENT_NAME": "workflow_dispatch",
    "REPOSITORY": REPOSITORY,
    "REF": "refs/heads/main",
    "SHA": COMMIT,
}


def plan(bench: Bench, **variables: str) -> dict[str, str]:
    """Run the script and read the outputs it wrote for GitHub."""
    outputs = bench.root / "outputs"
    finished = bench.run(SCRIPT, GITHUB_OUTPUT=str(outputs), **variables)
    assert finished.returncode == 0, finished.stderr
    lines = outputs.read_text(encoding="utf-8").splitlines()
    return dict(line.split("=", 1) for line in lines)


class TestWhatIsDeployed:
    """Only main's commits are deployed, and only once CI is green."""

    def test_a_green_push_to_main_deploys_the_commit_ci_tested(
        self, bench: Bench
    ) -> None:
        """The commit is the one CI ran on, not the workflow's own (AC-24)."""
        result = plan(bench, **GREEN_PUSH_TO_MAIN)

        assert result["deploy"] == "true"
        assert result["sha"] == COMMIT
        assert result["production"] == "false"

    def test_a_run_started_by_hand_on_main_deploys_main(self, bench: Bench) -> None:
        """Starting the workflow on main deploys main's current commit."""
        result = plan(bench, **DISPATCH_ON_MAIN)

        assert result["deploy"] == "true"
        assert result["sha"] == COMMIT

    @pytest.mark.parametrize(
        ("name", "value"),
        [
            ("RUN_EVENT", "pull_request"),
            ("RUN_EVENT", "pull_request_target"),
            ("RUN_EVENT", "workflow_dispatch"),
            ("RUN_CONCLUSION", "failure"),
            ("RUN_CONCLUSION", "cancelled"),
            ("RUN_CONCLUSION", "skipped"),
            ("RUN_CONCLUSION", ""),
            ("RUN_HEAD_BRANCH", "develop"),
            ("RUN_HEAD_BRANCH", "main-old"),
            ("RUN_HEAD_REPOSITORY", "someone/warmly"),
            ("RUN_HEAD_REPOSITORY", ""),
        ],
    )
    def test_anything_but_a_green_push_to_main_here_deploys_nothing(
        self, bench: Bench, name: str, value: str
    ) -> None:
        """A pull request (even from a fork's `main`) or a red CI deploys nothing."""
        result = plan(bench, **(GREEN_PUSH_TO_MAIN | {name: value}))

        assert result["deploy"] == "false"
        assert result["production"] == "false"
        assert result["reason"]

    @pytest.mark.parametrize("ref", ["refs/heads/develop", "refs/tags/v1", ""])
    def test_a_run_started_by_hand_elsewhere_deploys_nothing(
        self, bench: Bench, ref: str
    ) -> None:
        """Production deploys run only from main (PRD §10)."""
        result = plan(bench, **(DISPATCH_ON_MAIN | {"REF": ref}))

        assert result["deploy"] == "false"

    @pytest.mark.parametrize("event", ["push", "pull_request", "schedule", ""])
    def test_any_other_event_deploys_nothing(self, bench: Bench, event: str) -> None:
        """The workflow listens to two events; any other is refused."""
        result = plan(bench, **(DISPATCH_ON_MAIN | {"EVENT_NAME": event}))

        assert result["deploy"] == "false"

    @pytest.mark.parametrize("sha", ["", "abc", COMMIT.upper(), COMMIT + "0"])
    def test_a_commit_that_is_not_a_full_hash_is_refused(
        self, bench: Bench, sha: str
    ) -> None:
        """Exit 2: a deploy must name exactly one commit."""
        finished = bench.run(
            SCRIPT,
            GITHUB_OUTPUT=str(bench.root / "outputs"),
            **(GREEN_PUSH_TO_MAIN | {"RUN_HEAD_SHA": sha}),
        )

        assert finished.returncode == 2


class TestProductionIsGatedOff:
    """Production is in reach only when a person has switched it on."""

    def test_production_follows_a_green_main_when_switched_on(
        self, bench: Bench
    ) -> None:
        """`production_enabled` = `true` puts production in reach (AC-24)."""
        result = plan(bench, **GREEN_PUSH_TO_MAIN, PRODUCTION_ENABLED="true")

        assert result["deploy"] == "true"
        assert result["production"] == "true"

    @pytest.mark.parametrize(
        "value", ["", "True", "TRUE", "yes", "1", "true ", "false"]
    )
    def test_anything_but_exactly_true_keeps_production_off(
        self, bench: Bench, value: str
    ) -> None:
        """Unset, misspelt or capitalised all mean off: the gate fails closed."""
        result = plan(bench, **GREEN_PUSH_TO_MAIN, PRODUCTION_ENABLED=value)

        assert result["production"] == "false"

    def test_production_is_never_in_reach_when_nothing_is_deployed(
        self, bench: Bench
    ) -> None:
        """Switching production on does not deploy a red or foreign commit."""
        result = plan(
            bench,
            **(GREEN_PUSH_TO_MAIN | {"RUN_CONCLUSION": "failure"}),
            PRODUCTION_ENABLED="true",
        )

        assert result["deploy"] == "false"
        assert result["production"] == "false"


def test_could_not_run_without_a_place_for_its_answer(bench: Bench) -> None:
    """Without GITHUB_OUTPUT the answer would be lost, so the script stops."""
    finished = bench.run(SCRIPT, **GREEN_PUSH_TO_MAIN)

    assert finished.returncode == 2
    assert "GITHUB_OUTPUT" in finished.stderr
