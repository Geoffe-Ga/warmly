#!/usr/bin/env bash
# Apply pending database migrations to an environment (issue 61; ADR-0002,
# ADR-0011).
#
# Usage:
#   scripts/deploy/migrate.sh development|production
#
# Needs:
#   WARMLY_DATABASE_URL  the environment's administrative connection (the
#                        GitHub environment secret
#                        WARMLY_MIGRATION_DATABASE_URL), through Supabase's
#                        session pooler, with sslmode=require
#   WARMLY_AUTH_ISSUER   the environment's token issuer (the settings check
#                        it in production)
#
# The runner is python -m warmly.db.migrate with WARMLY_ENV=production, so
# its settings refuse a local database or one without TLS, as the API's do.
# Production is refused unless switched on (check-target.sh).
#
# Exit codes: 0 migrated, 1 refused or the migration failed, 2 not
# configured, 64 wrong usage.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
"$HERE/check-target.sh" "$@"

for name in WARMLY_DATABASE_URL WARMLY_AUTH_ISSUER; do
    if [[ -z "${!name:-}" ]]; then
        echo "migration: not configured. $name is not set." >&2
        exit 2
    fi
done

export WARMLY_ENV=production
python -m warmly.db.migrate || exit 1
