#!/usr/bin/env bash
# Refuse a build the Website must not publish (ADR-0020).
#
# Usage:
#   scripts/deploy/verify-artefact.sh <build folder>
#
# `npm run build` runs it on dist/ after Vite, so Railway's Website build
# fails, and nothing is published, unless:
#   - the folder has index.html and the _headers file only a production
#     build writes (deploy/website/host-files.ts);
#   - _headers sends the Content Security Policy with frame-ancestors
#     'none' (SEC-007) and, when VITE_API_ORIGIN is set, lets the app
#     connect to that origin;
#   - it holds no source map (a map carries every module's source);
#   - no file holds a mark of the in-memory test doubles or the component
#     gallery, which only the e2e build contains. The marks are the ones
#     e2e/production/routes.spec.ts looks for in the served scripts.
#
# Exit codes: 0 it may be published, 1 refused, 2 it could not be checked,
# 64 wrong usage.
set -euo pipefail

[[ $# -eq 1 ]] || {
    echo "Usage: $0 <build folder>" >&2
    exit 64
}
BUILD="$1"
[[ -d "$BUILD" ]] || {
    echo "artefact check: could not run. $BUILD is not a folder." >&2
    exit 2
}

DOUBLE_MARKS=("warmly.fake." "FAKE-KEY0" "Component gallery")

refuse() {
    echo "artefact check: refused. $1" >&2
    exit 1
}

for file in index.html _headers; do
    [[ -f "$BUILD/$file" ]] ||
        refuse "$file is missing, so this is not a production build."
done

POLICY="$(grep '^  Content-Security-Policy: ' "$BUILD/_headers" || true)"
[[ "$POLICY" == *"frame-ancestors 'none'"* ]] ||
    refuse "_headers does not send the Content Security Policy."

if [[ -n "${VITE_API_ORIGIN:-}" ]]; then
    [[ "$POLICY" == *"connect-src 'self' $VITE_API_ORIGIN"[\ \;]* ]] ||
        refuse "The policy does not let the app connect to VITE_API_ORIGIN."
fi

if [[ -n "$(find "$BUILD" -type f -name '*.map' -print -quit)" ]]; then
    refuse "It holds a source map. A production build makes none."
fi

for mark in "${DOUBLE_MARKS[@]}"; do
    if grep -rqF -- "$mark" "$BUILD"; then
        refuse "It holds a test double (an e2e build?). It is never published."
    fi
done

echo "artefact check: $BUILD is a production build and may be published."
