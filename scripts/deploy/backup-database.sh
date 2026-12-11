#!/usr/bin/env bash
# Back up Warmly's database, encrypted, before a migration (ADR-0011,
# amended 2026-12-11).
#
# Usage:
#   scripts/deploy/backup-database.sh production <folder>
#
# Needs:
#   WARMLY_DATABASE_URL       the administrative connection the migration
#                             uses (the GitHub environment secret
#                             WARMLY_MIGRATION_DATABASE_URL)
#   WARMLY_BACKUP_PASSPHRASE  at least 32 characters; the backup can be
#                             read only with it (GitHub environment secret
#                             of the same name, and the owner's password
#                             manager)
#
# Supabase's Free plan keeps no backups, so every deploy takes one first.
# Before the first migration the schema does not exist and there is
# nothing to back up: a note says so and the script succeeds. Otherwise
# it dumps the schema the migrations change, warmly_private, with pg_dump
# from a Postgres image pinned by digest (pg_dump must be at least the
# server's version), checks pg_restore can read the dump, and keeps it in
# <folder> only encrypted with AES-256: the repository is public, and so
# are the workflow artifacts the backup is kept in. The plain dump lives in
# a private temporary file and is removed however the script ends. The URL
# and the passphrase reach their commands only through the environment
# and a file descriptor, never as arguments.
#
# Restore: docs/runbooks/environments.md, "Restoring a backup".
#
# Exit codes: 0 backed up, 1 refused or a step failed, 2 not configured,
# 64 wrong usage.
set -euo pipefail

POSTGRES="postgres:17.7-bookworm@sha256:86e0b703649d7a792bd9243ee28afc9d8f7c6b2b5638077c9d6882d4d472bbfd"
SCHEMA="warmly_private"
SHORTEST_PASSPHRASE=32

[[ $# -eq 2 ]] || {
    echo "Usage: $0 production <folder>" >&2
    exit 64
}
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
"$HERE/check-target.sh" "$1"
FOLDER="$2"

not_configured() {
    echo "database backup: not configured. $1" >&2
    exit 2
}

failed() {
    echo "database backup: failed. $1 Nothing was migrated." >&2
    exit 1
}

for name in WARMLY_DATABASE_URL WARMLY_BACKUP_PASSPHRASE; do
    [[ -n "${!name:-}" ]] || not_configured "$name is not set."
done
((${#WARMLY_BACKUP_PASSPHRASE} >= SHORTEST_PASSPHRASE)) ||
    not_configured "WARMLY_BACKUP_PASSPHRASE is shorter than $SHORTEST_PASSPHRASE characters."

umask 077
mkdir -p "$FOLDER"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"

# shellcheck disable=SC2016 # expanded inside the container, not here
exists="$(QUERY="select exists (select from pg_namespace where nspname = '$SCHEMA')" \
    docker run --rm -e WARMLY_DATABASE_URL -e QUERY "$POSTGRES" sh -c \
    'exec psql "$WARMLY_DATABASE_URL" --no-psqlrc --tuples-only --no-align --command="$QUERY"')" ||
    failed "Could not ask the database whether $SCHEMA exists."
case "$exists" in
t) ;;
f)
    echo "No $SCHEMA schema existed at $stamp: nothing to back up before the first migration." \
        > "$FOLDER/warmly-$stamp.nothing-to-back-up.txt"
    echo "Nothing to back up: $SCHEMA does not exist yet."
    exit 0
    ;;
*) failed "The database gave an unclear answer about $SCHEMA." ;;
esac

plain="$(mktemp)"
kept="$FOLDER/warmly-$stamp.dump.gpg"
finished=""
clean_up() {
    rm -f "$plain"
    [[ -n "$finished" ]] || rm -f "$kept"
}
trap clean_up EXIT

# shellcheck disable=SC2016 # expanded inside the container, not here
docker run --rm -e WARMLY_DATABASE_URL "$POSTGRES" sh -c \
    'exec pg_dump --dbname="$WARMLY_DATABASE_URL" --format=custom --schema='"$SCHEMA"' --no-owner' \
    > "$plain" || failed "pg_dump did not finish."
[[ -s "$plain" ]] || failed "The dump is empty."
docker run --rm -i "$POSTGRES" pg_restore --list < "$plain" > /dev/null ||
    failed "pg_restore cannot read the dump."

gpg --batch --yes --no-tty --pinentry-mode loopback --passphrase-fd 3 \
    --symmetric --cipher-algo AES256 --output "$kept" "$plain" \
    3<<< "$WARMLY_BACKUP_PASSPHRASE" || failed "The dump could not be encrypted."

finished="yes"
echo "Backed up $SCHEMA to $kept."
