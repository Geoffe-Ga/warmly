#!/usr/bin/env bash
# Build the app for an environment, then check it (issue 61; ADR-0011).
#
# Usage:
#   scripts/deploy/build-frontend.sh <output folder>
#
# Needs, from the environment's GitHub variables (all public by design):
#   VITE_SUPABASE_URL              the Supabase project URL
#   VITE_SUPABASE_PUBLISHABLE_KEY  its publishable key (sb_publishable_...)
#   VITE_API_ORIGIN                the app's own origin: the API is reached
#                                  through it (the Pages proxy)
# Other VITE_ variables in the environment, such as the Creekmasons sign-in
# ones, are read by the build as they are.
#
# The mode is always production: the e2e build, with its in-memory
# doubles, cannot be made here. Source maps are removed, then the result is
# checked by verify-artefact.sh, so nothing else can be published.
#
# Exit codes: 0 built and checked, 1 the build or the check failed,
# 2 not configured, 64 wrong usage.
set -euo pipefail

[[ $# -eq 1 ]] || {
    echo "Usage: $0 <output folder>" >&2
    exit 64
}
OUT="$1"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ORIGIN_PATTERN='^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?$'

not_configured() {
    echo "frontend build: not configured. $1" >&2
    exit 2
}

for name in VITE_SUPABASE_URL VITE_SUPABASE_PUBLISHABLE_KEY VITE_API_ORIGIN; do
    [[ -n "${!name:-}" ]] || not_configured "$name is not set."
done
for name in VITE_SUPABASE_URL VITE_API_ORIGIN; do
    [[ "${!name}" =~ $ORIGIN_PATTERN ]] ||
        not_configured "$name must be a bare https origin, with no path."
done
# Every VITE_ value is shipped to the browser. The key is never printed.
[[ "$VITE_SUPABASE_PUBLISHABLE_KEY" == sb_publishable_* ]] ||
    not_configured "VITE_SUPABASE_PUBLISHABLE_KEY is not a publishable key."

npx vite build --mode production --outDir "$OUT" --emptyOutDir || exit 1
find "$OUT" -type f -name '*.map' -delete
"$HERE/verify-artefact.sh" "$OUT"
