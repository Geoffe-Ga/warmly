#!/usr/bin/env bash
# May this run change this environment? (issue 61; ADR-0011; PRD §8, §10)
#
# Usage:
#   scripts/deploy/check-target.sh development|production
#
# Development: always. Production: only when PRODUCTION_ENABLED, the
# repository variable production_enabled, is exactly "true". Every step
# that writes to an environment (the migration, the API deploy) runs this
# first, so production stays out of reach while it is switched off even if
# a workflow condition were wrong.
#
# Exit codes: 0 may go ahead, 1 refused, 64 wrong usage.
set -euo pipefail

[[ $# -eq 1 ]] || {
    echo "Usage: $0 development|production" >&2
    exit 64
}

case "$1" in
development) ;;
production)
    if [[ "${PRODUCTION_ENABLED:-}" != "true" ]]; then
        echo "deploy target: refused. production is switched off" \
            "(the repository variable production_enabled is not \"true\")." >&2
        exit 1
    fi
    ;;
*)
    echo "Usage: $0 development|production" >&2
    exit 64
    ;;
esac
