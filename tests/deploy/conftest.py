"""Run the deploy scripts with stand-ins for the tools they would call.

Each stand-in is a small shell script placed first on the PATH. It writes
down how it was called, and answers from files a test prepares, so no test
here reaches a network, a container engine, Fly.io or Cloudflare.
"""

import os
import stat
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]

# Variables a developer's shell or CI may hold that would change a script's
# answer. They are removed so each test states what it sets.
_CLEARED_PREFIXES = (
    "WARMLY_",
    "VITE_",
    "FLY_",
    "SMOKE_",
    "PRODUCTION_",
    "GITHUB_",
    "RUN_",
)
_CLEARED_NAMES = frozenset({"EVENT_NAME", "REF", "SHA", "REPOSITORY", "IMAGE"})


@dataclass
class Bench:
    """A folder of stand-in tools and a way to run a script with them."""

    root: Path

    @property
    def bin(self) -> Path:
        """Where the stand-ins live; first on the PATH."""
        return self.root / "bin"

    def tool(self, name: str, body: str = "exit 0") -> None:
        """Add a stand-in that records its arguments, then runs ``body``.

        Args:
            name: The command it replaces.
            body: Shell code run after the call is recorded.
        """
        script = self.bin / name
        script.write_text(
            "#!/usr/bin/env bash\n"
            f'printf "%s\\n" "$*" >> "{self.root}/{name}.calls"\n'
            f"{body}\n",
            encoding="utf-8",
        )
        script.chmod(script.stat().st_mode | stat.S_IXUSR)

    def calls(self, name: str) -> list[str]:
        """Every call made to a stand-in, one line of arguments each."""
        record = self.root / f"{name}.calls"
        if not record.is_file():
            return []
        return record.read_text(encoding="utf-8").splitlines()

    def run(
        self, script: str, *arguments: str, **variables: str
    ) -> subprocess.CompletedProcess[str]:
        """Run a script from the repository with the stand-ins in front.

        Args:
            script: Its path from the repository root.
            arguments: Its arguments.
            variables: Environment variables to set for it.

        Returns:
            The finished process, with its output captured as text.
        """
        environment = {
            key: value
            for key, value in os.environ.items()
            if not key.startswith(_CLEARED_PREFIXES) and key not in _CLEARED_NAMES
        }
        environment["PATH"] = os.pathsep.join(
            [str(self.bin), str(Path(sys.executable).parent), environment["PATH"]]
        )
        environment.update(variables)
        return subprocess.run(
            [str(ROOT / script), *arguments],
            cwd=ROOT,
            env=environment,
            capture_output=True,
            text=True,
            stdin=subprocess.DEVNULL,
            timeout=60,
            check=False,
        )


@pytest.fixture
def bench(tmp_path: Path) -> Bench:
    """An empty bench in a temporary folder."""
    (tmp_path / "bin").mkdir()
    return Bench(tmp_path)
