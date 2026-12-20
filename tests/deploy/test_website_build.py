"""How Railway's builder is told to build the Website (ADR-0020).

Railway builds ``warmly-web`` with Railpack, which picks one language for a
repository and tries Python before Node. This repository's root holds both
(``requirements.txt`` for the API, ``package.json`` for the app), so left
alone Railpack installs the API's Python packages, never runs
``npm run build``, and the deploy fails. That is what the first deploy on
Railway did.

``deploy/website/railpack.json`` names the Node provider, and the service
variable ``RAILPACK_CONFIG_FILE`` points Railpack at it, the way
``RAILWAY_DOCKERFILE_PATH`` points the API's build at its Dockerfile. No
test here runs Railpack: they hold the file and the runbook to each other.
"""

import json
import re

from tests.deploy.conftest import ROOT

CONFIG = ROOT / "deploy" / "website" / "railpack.json"
RUNBOOK = ROOT / "docs" / "runbooks" / "railway.md"


def _website_variables() -> dict[str, str]:
    """The runbook's ``warmly-web`` variables: name to the value in backticks."""
    text = RUNBOOK.read_text(encoding="utf-8")
    heading = "### `warmly-web`"
    assert heading in text, (
        f"{RUNBOOK.name} has no {heading} section; these tests read the "
        "Website's variables from its table."
    )
    section = text.split(heading, 1)[1].split("\n## ", 1)[0]
    rows = re.findall(r"^\| `([A-Z_]+)` \| `([^`]+)`", section, flags=re.MULTILINE)
    return dict(rows)


def test_the_website_is_built_as_the_node_app_and_nothing_else_is_set() -> None:
    """The file forces the provider and leaves every other choice to the build.

    Packages and the start command stay Railpack's own, and it builds with
    ``npm run build``. The install command is set by a variable, not here.
    """
    config = json.loads(CONFIG.read_text(encoding="utf-8"))

    assert config == {
        "$schema": "https://schema.railpack.com",
        "provider": "node",
    }


def test_the_runbook_points_the_builder_at_that_file() -> None:
    """A path Railpack cannot find stops the build, so the two must agree."""
    variables = _website_variables()

    assert variables["RAILPACK_CONFIG_FILE"] == str(CONFIG.relative_to(ROOT))


def test_the_runbook_serves_the_folder_the_build_checks() -> None:
    """The served folder is the one ``npm run build`` writes and verifies."""
    scripts = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["scripts"]
    checked = re.search(r"verify-artefact\.sh (\S+)$", scripts["build"])

    assert checked is not None
    assert _website_variables()["RAILPACK_SPA_OUTPUT_DIR"] == checked.group(1)


def test_the_runbook_builds_with_the_node_version_ci_uses() -> None:
    """One Node version builds what the tests ran against."""
    workflow = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    versions = set(re.findall(r"node-version: ['\"]?(\d+)", workflow))

    assert len(versions) == 1, (
        f"CI sets more than one Node version ({sorted(versions)}). Decide which "
        "job's version builds the Website, and read that job's here."
    )
    assert versions == {_website_variables()["RAILPACK_NODE_VERSION"]}


def test_the_runbook_installs_packages_the_way_ci_does() -> None:
    """A lockfile that disagrees with ``package.json`` stops the deploy too."""
    workflow = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    installs = set(re.findall(r"run: (npm (?:ci|install)\b[^\n]*)", workflow))

    assert len(installs) == 1, (
        f"CI installs the app's packages in more than one way ({sorted(installs)}). "
        "Decide which one the Website's build must match, and read that one here."
    )
    assert installs == {_website_variables()["RAILPACK_NODE_NPM_INSTALL"]}
