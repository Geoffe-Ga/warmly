"""The README describes what the code does, in words that do not go stale.

It is the first thing a person reads, and it once went on calling the
project "pre-implementation" long after that stopped being true. No test
can tell whether its list of features is complete: that is an item on the
release checklist. These tests hold the two things a machine can see: every
file it points at exists, and it carries no line about progress.
"""

import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
README = ROOT / "README.md"
CHECKLIST = ROOT / "docs" / "release-checklist.md"
# A Markdown link's target: the text between "](" and ")".
_LINK = re.compile(r"\]\(([^)\s]+)\)")
# Words that say how far along the work is. They are true for a while, and
# then they are not.
STALE = (
    "**status:**",
    "pre-implementation",
    "in progress",
    "coming soon",
    "not yet",
    "work in progress",
    "wip",
    "todo",
)


def local_targets(text: str) -> list[str]:
    """List the files a document links to in its own repository.

    Args:
        text: The document, as Markdown.

    Returns:
        Each link target that is not a web address or a bare anchor, without
        its anchor.
    """
    targets: list[str] = []
    for found in _LINK.findall(text):
        path = found.split("#", maxsplit=1)[0]
        if path and "://" not in path and not path.startswith("mailto:"):
            targets.append(path)
    return targets


def stale_phrases(text: str) -> list[str]:
    """List the progress words a document uses.

    Args:
        text: The document.

    Returns:
        Each phrase of `STALE` found as whole words, whatever its case.
    """
    lowered = text.lower()
    return [
        phrase
        for phrase in STALE
        if re.search(rf"(?<![a-z]){re.escape(phrase)}(?![a-z])", lowered)
    ]


def test_local_targets_leaves_out_web_addresses_and_anchors() -> None:
    """Only files in the repository are checked."""
    text = (
        "[a](docs/a.md) [b](https://example.com/b) [c](#section) "
        "[d](docs/d.md#part) [e](mailto:someone@example.com)"
    )

    assert local_targets(text) == ["docs/a.md", "docs/d.md"]


@pytest.mark.parametrize(
    ("text", "found"),
    [
        ("> **Status:** early days.", ["**status:**"]),
        ("Passkeys are coming soon.", ["coming soon"]),
        ("Sync is a work in progress.", ["in progress", "work in progress"]),
        ("The icons are not yet drawn. TODO: draw them.", ["not yet", "todo"]),
        ("A swipe gesture, and a response status code.", []),
    ],
)
def test_stale_phrases_finds_words_about_progress(
    text: str, found: list[str]
) -> None:
    """A phrase counts as whole words only, in any case."""
    assert stale_phrases(text) == found


def test_every_file_the_readme_links_to_exists() -> None:
    """A link to a file that was moved or deleted fails here."""
    targets = local_targets(README.read_text(encoding="utf-8"))

    assert targets, "the README links to no file in the repository"
    missing = [path for path in targets if not (ROOT / path).exists()]
    assert not missing, f"the README links to files that do not exist: {missing}"


def test_the_readme_says_nothing_about_progress() -> None:
    """It says what the code does, not how far along the work is."""
    found = stale_phrases(README.read_text(encoding="utf-8"))

    assert not found, f"the README talks about progress: {found}"


def test_the_release_checklist_has_the_readme_read_by_a_person() -> None:
    """Whether the feature list is complete is a person's check."""
    text = CHECKLIST.read_text(encoding="utf-8")

    assert "## The README" in text
    assert "What it does" in text
