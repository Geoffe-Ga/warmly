"""The backup taken before every migration: `scripts/deploy/backup-database.sh`.

Supabase's Free plan keeps no backups, so the deploy takes its own before
it migrates (ADR-0011, amended 2026-12-11). The rules:

- it backs up Warmly's own schema, `warmly_private`, which is all the
  migrations change, with a `pg_dump` from a Postgres image pinned by
  digest;
- before the first migration that schema does not exist yet, so there is
  nothing to back up: it says so in a note and lets the migration run;
- the dump is checked to be readable by `pg_restore` before it is kept;
- it is kept only encrypted (AES-256, with the passphrase in the GitHub
  secret `WARMLY_BACKUP_PASSPHRASE`), because the repository is public
  and so are its workflow artifacts;
- the plain dump never outlives the script, and neither the database URL
  nor the passphrase is ever an argument of a command;
- any failure stops the deploy before the migration runs.

`docker` and `gpg` are stand-ins that write down how they were called.
"""

from pathlib import Path

import pytest

from tests.deploy.conftest import Bench

SCRIPT = "scripts/deploy/backup-database.sh"
DATABASE_URL = "postgresql://postgres.ref:not-a-password@pooler.example:5432/postgres"
PASSPHRASE = "correct horse battery staple, but longer"
ON = {"PRODUCTION_ENABLED": "true"}
SETTINGS = {
    "WARMLY_DATABASE_URL": DATABASE_URL,
    "WARMLY_BACKUP_PASSPHRASE": PASSPHRASE,
    **ON,
}

# The stand-in docker answers `pg_dump` with a dump and `pg_restore` by
# reading it. DUMP and RESTORE choose how each behaves.
DOCKER = """
if [[ "$*" == *"exec psql"* ]]; then
    case "${EXISTS-t}" in
    fail) exit 1 ;;
    *) echo "${EXISTS-t}" ;;
    esac
elif [[ "$*" == *"exec pg_dump"* ]]; then
    echo "url=${WARMLY_DATABASE_URL:+set}" >> "ROOT/docker.env"
    case "${DUMP:-ok}" in
    ok) printf 'PGDMP a dump' ;;
    empty) ;;
    fail) printf 'half a dump'; exit 1 ;;
    esac
elif [[ " $* " == *" pg_restore "* ]]; then
    cat > "ROOT/restored"
    [[ "${RESTORE:-ok}" == ok ]] || exit 1
    echo "; Archive created at 2026-12-11"
fi
"""

# The stand-in gpg reads the passphrase from the descriptor it is given
# and writes the "encrypted" file. GPG=fail leaves half a file and fails.
GPG = """
fd=""
out=""
previous=""
for argument in "$@"; do
    [[ "$previous" == --passphrase-fd ]] && fd="$argument"
    [[ "$previous" == --output ]] && out="$argument"
    previous="$argument"
done
[[ -n "$fd" ]] && eval "cat <&$fd" > "ROOT/passphrase"
printf 'encrypted' > "$out"
[[ "${GPG:-ok}" == ok ]] || exit 1
"""


@pytest.fixture
def backup(bench: Bench) -> Bench:
    """A bench with stand-in `docker` and `gpg`, and its own TMPDIR."""
    bench.tool("docker", DOCKER.replace("ROOT", str(bench.root)))
    bench.tool("gpg", GPG.replace("ROOT", str(bench.root)))
    (bench.root / "tmp").mkdir()
    return bench


def run(bench: Bench, *arguments: str, **variables: str) -> tuple[int, str, Path]:
    """Back up into a fresh folder; return the exit code, the output, the folder."""
    folder = bench.root / "kept"
    finished = bench.run(
        SCRIPT,
        *(arguments or ("production", str(folder))),
        TMPDIR=str(bench.root / "tmp"),
        **variables,
    )
    return finished.returncode, finished.stdout + finished.stderr, folder


def kept(folder: Path) -> list[str]:
    """The files the backup left in its folder."""
    return sorted(path.name for path in folder.iterdir()) if folder.is_dir() else []


class TestABackup:
    """A readable, encrypted dump of Warmly's schema, and nothing else."""

    def test_keeps_one_encrypted_dump(self, backup: Bench) -> None:
        """One `.dump.gpg` file, and the plain dump is gone."""
        code, output, folder = run(backup, **SETTINGS)

        assert code == 0, output
        [name] = kept(folder)
        assert name.startswith("warmly-")
        assert name.endswith(".dump.gpg")
        assert (folder / name).read_text(encoding="utf-8") == "encrypted"
        assert not list((backup.root / "tmp").iterdir())

    def test_dumps_warmly_s_schema_with_the_pinned_postgres(
        self, backup: Bench
    ) -> None:
        """pg_dump from a digest-pinned image, custom format, one schema."""
        run(backup, **SETTINGS)

        dump = next(call for call in backup.calls("docker") if "pg_dump" in call)
        assert "-e WARMLY_DATABASE_URL" in dump
        assert "postgres:17" in dump
        assert "@sha256:" in dump
        assert "--format=custom" in dump
        assert "--schema=warmly_private" in dump
        assert (backup.root / "docker.env").read_text(encoding="utf-8") == "url=set\n"

    def test_checks_the_dump_restores_before_keeping_it(self, backup: Bench) -> None:
        """pg_restore reads the very dump that is then encrypted."""
        run(backup, **SETTINGS)

        assert any("pg_restore --list" in call for call in backup.calls("docker"))
        assert (backup.root / "restored").read_text(encoding="utf-8") == "PGDMP a dump"

    def test_encrypts_with_aes_256_and_the_passphrase(self, backup: Bench) -> None:
        """Symmetric AES-256; the passphrase arrives on a descriptor."""
        run(backup, **SETTINGS)

        [encrypt] = backup.calls("gpg")
        assert "--symmetric" in encrypt
        assert "--cipher-algo AES256" in encrypt
        given = (backup.root / "passphrase").read_text(encoding="utf-8")
        assert given.strip() == PASSPHRASE

    def test_never_names_the_url_or_the_passphrase(self, backup: Bench) -> None:
        """Neither is printed, nor passed to a command as an argument."""
        _, output, _ = run(backup, **SETTINGS)

        calls = backup.calls("docker") + backup.calls("gpg")
        for secret in (DATABASE_URL, PASSPHRASE):
            assert secret not in output
            assert all(secret not in call for call in calls)


class TestBeforeTheFirstMigration:
    """A database Warmly has never migrated has nothing to back up."""

    def test_leaves_a_note_and_lets_the_migration_run(self, backup: Bench) -> None:
        """Exit 0, a note in place of a dump, nothing dumped or encrypted."""
        code, output, folder = run(backup, **SETTINGS, EXISTS="f")

        assert code == 0, output
        [name] = kept(folder)
        assert name.endswith(".nothing-to-back-up.txt")
        assert "warmly_private" in (folder / name).read_text(encoding="utf-8")
        assert not any("pg_dump" in call for call in backup.calls("docker"))
        assert not backup.calls("gpg")

    def test_asks_with_the_url_only_in_the_environment(self, backup: Bench) -> None:
        """The question goes through psql in the same pinned image."""
        run(backup, **SETTINGS)

        [ask] = [call for call in backup.calls("docker") if "psql" in call]
        assert "-e WARMLY_DATABASE_URL" in ask
        assert "@sha256:" in ask
        assert DATABASE_URL not in ask

    @pytest.mark.parametrize("answer", ["fail", "", "yes", "t f"])
    def test_an_unclear_answer_stops_the_deploy(
        self, backup: Bench, answer: str
    ) -> None:
        """Only a plain yes or no is believed; anything else is exit 1."""
        code, _, folder = run(backup, **SETTINGS, EXISTS=answer)

        assert code == 1
        assert kept(folder) == []
        assert not backup.calls("gpg")


class TestNothingIsKeptWhenAStepFails:
    """A failed backup fails the step, so the migration never runs."""

    @pytest.mark.parametrize("dump", ["fail", "empty"])
    def test_a_failed_or_empty_dump(self, backup: Bench, dump: str) -> None:
        """Exit 1; nothing encrypted, nothing kept, nothing left behind."""
        code, _, folder = run(backup, **SETTINGS, DUMP=dump)

        assert code == 1
        assert not backup.calls("gpg")
        assert kept(folder) == []
        assert not list((backup.root / "tmp").iterdir())

    def test_a_dump_pg_restore_cannot_read(self, backup: Bench) -> None:
        """Exit 1 before anything is encrypted."""
        code, _, folder = run(backup, **SETTINGS, RESTORE="fail")

        assert code == 1
        assert not backup.calls("gpg")
        assert kept(folder) == []

    def test_a_failed_encryption_leaves_no_half_file(self, backup: Bench) -> None:
        """Exit 1, and the half-written file is removed."""
        code, _, folder = run(backup, **SETTINGS, GPG="fail")

        assert code == 1
        assert kept(folder) == []
        assert not list((backup.root / "tmp").iterdir())


class TestWhenItRefuses:
    """Production only, switched on, and fully configured."""

    def test_production_switched_off_is_refused(self, backup: Bench) -> None:
        """Exit 1 and nothing is read (check-target.sh)."""
        settings = {k: v for k, v in SETTINGS.items() if k not in ON}

        code, _, _ = run(backup, **settings)

        assert code == 1
        assert not backup.calls("docker")

    @pytest.mark.parametrize(
        "arguments",
        [(), ("production",), ("development", "FOLDER"), ("production", "a", "b")],
    )
    def test_wrong_usage(self, backup: Bench, arguments: tuple[str, ...]) -> None:
        """Exit 64: production and a folder, nothing else."""
        folder = str(backup.root / "kept")
        given = [folder if argument == "FOLDER" else argument for argument in arguments]

        finished = backup.run(SCRIPT, *given, **SETTINGS)

        assert finished.returncode == 64
        assert not backup.calls("docker")
        assert not (backup.root / "kept").exists()

    @pytest.mark.parametrize(
        "missing", ["WARMLY_DATABASE_URL", "WARMLY_BACKUP_PASSPHRASE"]
    )
    def test_could_not_run_without_its_settings(
        self, backup: Bench, missing: str
    ) -> None:
        """Exit 2, naming the variable, never a value."""
        settings = {k: v for k, v in SETTINGS.items() if k != missing}

        code, output, _ = run(backup, **settings)

        assert code == 2
        assert missing in output
        assert not backup.calls("docker")

    def test_a_short_passphrase_is_refused(self, backup: Bench) -> None:
        """Fewer than 32 characters is too easy to guess: exit 2."""
        code, output, _ = run(
            backup, **(SETTINGS | {"WARMLY_BACKUP_PASSPHRASE": "x" * 31})
        )

        assert code == 2
        assert "WARMLY_BACKUP_PASSPHRASE" in output
        assert "x" * 31 not in output
        assert not backup.calls("docker")
