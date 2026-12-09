#!/usr/bin/env bash
# Refuse to publish anything but a production build (issue 61; ADR-0011).
#
# Usage:
#   scripts/deploy/verify-artefact.sh <build folder>
#
# A build may be published only if:
#   - it has index.html and the host files only a production build writes
#     (_headers and _routes.json, from deploy/pages/host-files.ts);
#   - _headers sends the Content Security Policy with frame-ancestors
#     'none' (SEC-007);
#   - _routes.json sends /v1/* to the API proxy and nothing else;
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
EXPECTED_ROUTES='{"version":1,"include":["/v1/*"],"exclude":[]}'

refuse() {
    echo "artefact check: refused. $1" >&2
    exit 1
}

for file in index.html _headers _routes.json; do
    [[ -f "$BUILD/$file" ]] ||
        refuse "$file is missing, so this is not a production build."
done

grep -q '^  Content-Security-Policy: .*frame-ancestors '"'none'" "$BUILD/_headers" ||
    refuse "_headers does not send the Content Security Policy."

[[ "$(tr -d ' \n\r\t' < "$BUILD/_routes.json")" == "$EXPECTED_ROUTES" ]] ||
    refuse "_routes.json must send /v1/* to the API proxy and nothing else."

if [[ -n "$(find "$BUILD" -type f -name '*.map' -print -quit)" ]]; then
    refuse "It holds a source map. Remove them before publishing."
fi

for mark in "${DOUBLE_MARKS[@]}"; do
    if grep -rqF -- "$mark" "$BUILD"; then
        refuse "It holds a test double (an e2e build?). It is never published."
    fi
done

echo "artefact check: $BUILD is a production build and may be published."
