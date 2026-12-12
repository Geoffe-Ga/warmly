#!/usr/bin/env bash
# The deploy smoke check for Warmly on Railway (ADR-0020; PRD §8, §10).
#
# Usage:
#   scripts/smoke.sh https://<app origin> https://<api origin>
#   e.g. scripts/smoke.sh https://warmly.geoffe-gallinger.com \
#            https://api.warmly.geoffe-gallinger.com
#
# The app (Railway's Website service) and the API (the warmly-api service)
# are two origins, so it asks each one what the browser would:
#   health        GET <api>/v1/health answers 200 with "status":"ok"
#   ready         GET <api>/v1/ready answers 200 with "status":"ready" (the
#                 API can use its database)
#   app headers   GET <app>/ answers 200 with the Content Security Policy
#                 (frame-ancestors 'none', and connect-src naming the API
#                 origin), HSTS and nosniff
#   deep link     GET <app>/journal answers 200 with the same policy, so a
#                 reload on any screen gets the app, not a 404
#   cors allowed  a preflight from the app origin is allowed, for exactly
#                 that origin
#   cors refused  a preflight from any other origin gets no allow headers
#
# It signs in as nobody and reads or writes no data (REL-007).
#
# A deploy takes a moment to start answering, so each check is tried up to
# SMOKE_ATTEMPTS times (default 10), SMOKE_DELAY_SECONDS apart (default 6).
# Every check runs even after one fails, so the report names all of them.
#
# Exit codes: 0 every check passed, 1 a check failed, 2 it could not run,
# 64 wrong usage.
set -euo pipefail

usage() {
    echo "Usage: $0 https://<app origin> https://<api origin>   (no path, no trailing slash)" >&2
    exit 64
}

could_not_run() {
    echo "smoke check: could not run. $1" >&2
    exit 2
}

ORIGIN_PATTERN='^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?$'
[[ $# -eq 2 ]] || usage
APP="$1"
API="$2"
[[ "$APP" =~ $ORIGIN_PATTERN && "$API" =~ $ORIGIN_PATTERN ]] || usage
[[ "$APP" != "$API" ]] || usage

# An origin the API must refuse. .invalid can never be a real domain.
OTHER_ORIGIN="https://smoke-check.invalid"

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
# Extra arguments go to curl before the URL. A request that gets no answer
# leaves STATUS empty.
fetch() {
    local url="$1"
    shift
    : > "$WORK/body"
    : > "$WORK/headers"
    STATUS="$(curl -sS --max-time 10 --proto '=https' \
        -o "$WORK/body" -D "$WORK/headers" -w '%{http_code}' "$@" "$url" 2> /dev/null)" ||
        STATUS=""
}

# A preflight for a GET, as a browser on $1 would send it.
preflight() {
    fetch "$API/v1/health" -X OPTIONS \
        -H "Origin: $1" -H "Access-Control-Request-Method: GET"
}

has_header() {
    tr -d '\r' < "$WORK/headers" | grep -qiE "$1"
}

# An origin as a regular expression, its dots taken literally.
literal() {
    printf '%s' "$1" | sed 's/[.]/[.]/g'
}

check_health() {
    fetch "$API/v1/health"
    [[ "$STATUS" == "200" ]] && grep -q '"status":"ok"' "$WORK/body"
}

check_ready() {
    fetch "$API/v1/ready"
    [[ "$STATUS" == "200" ]] && grep -q '"status":"ready"' "$WORK/body"
}

# The app's policy on whatever was fetched last.
app_policy_holds() {
    [[ "$STATUS" == "200" ]] &&
        has_header "^content-security-policy:.*frame-ancestors 'none'" &&
        has_header "^content-security-policy:.*connect-src 'self' $(literal "$API")( |;|$)"
}

check_app_headers() {
    fetch "$APP/"
    app_policy_holds &&
        has_header '^strict-transport-security: *max-age=' &&
        has_header '^x-content-type-options: *nosniff'
}

check_deep_link() {
    fetch "$APP/journal"
    app_policy_holds
}

check_cors_allowed() {
    preflight "$APP"
    [[ "$STATUS" == "204" ]] &&
        has_header "^access-control-allow-origin: *$(literal "$APP") *$"
}

check_cors_refused() {
    preflight "$OTHER_ORIGIN"
    [[ -n "$STATUS" ]] && ! has_header '^access-control-allow-'
}

run_check() {
    case "$1" in
    health) check_health ;;
    ready) check_ready ;;
    "app headers") check_app_headers ;;
    "deep link") check_deep_link ;;
    "cors allowed") check_cors_allowed ;;
    "cors refused") check_cors_refused ;;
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
attempt "deep link" || result=1
attempt "cors allowed" || result=1
attempt "cors refused" || result=1
exit "$result"
