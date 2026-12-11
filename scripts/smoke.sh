#!/usr/bin/env bash
# The deploy smoke check (issue 61; ADR-0011; PRD §8, §10).
#
# Usage:
#   scripts/smoke.sh https://<origin>
#
# Asks a deployed environment's public origin three things, through the
# same paths the browser uses (so it also proves the Pages proxy reaches
# the API):
#   health       GET /v1/health answers 200 with "status":"ok"
#   ready        GET /v1/ready answers 200 with "status":"ready" (the
#                API can use its database)
#   app headers  GET / is served with the Content Security Policy
#                (with frame-ancestors 'none'), HSTS and nosniff
#
# It signs in as nobody and reads or writes no data (REL-007). The fuller
# check, with a synthetic account and a ciphertext round trip, is #64.
#
# A deploy takes a moment to start answering, so each check is tried up to
# SMOKE_ATTEMPTS times (default 10), SMOKE_DELAY_SECONDS apart (default 6).
# Every check runs even after one fails, so the report names all of them.
#
# Exit codes: 0 every check passed, 1 a check failed, 2 it could not run,
# 64 wrong usage.
set -euo pipefail

usage() {
    echo "Usage: $0 https://<origin>   (no path, no trailing slash)" >&2
    exit 64
}

could_not_run() {
    echo "smoke check: could not run. $1" >&2
    exit 2
}

ORIGIN="${1:-}"
ORIGIN_PATTERN='^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?$'
[[ $# -eq 1 && "$ORIGIN" =~ $ORIGIN_PATTERN ]] || usage

ATTEMPTS="${SMOKE_ATTEMPTS:-10}"
DELAY="${SMOKE_DELAY_SECONDS:-6}"
[[ "$ATTEMPTS" =~ ^[0-9]+$ ]] || usage
((ATTEMPTS >= 1 && ATTEMPTS <= 100)) || usage
[[ "$DELAY" =~ ^[0-9]+$ ]] || usage

command -v curl > /dev/null 2>&1 || could_not_run "curl is not installed."

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
STATUS=""

# Fetch a URL into $WORK/body and $WORK/headers; its status into STATUS.
# A request that gets no answer leaves STATUS empty.
fetch() {
    : > "$WORK/body"
    : > "$WORK/headers"
    STATUS="$(curl -sS --max-time 10 --proto '=https' \
        -o "$WORK/body" -D "$WORK/headers" -w '%{http_code}' "$1" 2> /dev/null)" ||
        STATUS=""
}

check_health() {
    fetch "$ORIGIN/v1/health"
    [[ "$STATUS" == "200" ]] && grep -q '"status":"ok"' "$WORK/body"
}

check_ready() {
    fetch "$ORIGIN/v1/ready"
    [[ "$STATUS" == "200" ]] && grep -q '"status":"ready"' "$WORK/body"
}

has_header() {
    tr -d '\r' < "$WORK/headers" | grep -qiE "$1"
}

check_app_headers() {
    fetch "$ORIGIN/"
    [[ "$STATUS" == "200" ]] &&
        has_header "^content-security-policy:.*frame-ancestors 'none'" &&
        has_header '^strict-transport-security: *max-age=' &&
        has_header '^x-content-type-options: *nosniff'
}

run_check() {
    case "$1" in
    health) check_health ;;
    ready) check_ready ;;
    "app headers") check_app_headers ;;
    esac
}

# Try one check until it passes or the budget runs out.
attempt() {
    local name="$1" try
    for ((try = 1; try <= ATTEMPTS; try++)); do
        if run_check "$name"; then
            echo "$name: ok"
            return 0
        fi
        if ((try < ATTEMPTS)); then
            sleep "$DELAY"
        fi
    done
    echo "$name: FAILED (last status: ${STATUS:-no answer})" >&2
    return 1
}

result=0
attempt "health" || result=1
attempt "ready" || result=1
attempt "app headers" || result=1
exit "$result"
