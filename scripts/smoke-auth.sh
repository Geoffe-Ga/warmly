#!/usr/bin/env bash
# The sign-in smoke test (issue 78): the app's real auth client and the
# API's real token check against a real Supabase Auth server.
#
# Usage:
#   scripts/smoke-auth.sh            against the local stack (needs Docker)
#   scripts/smoke-auth.sh --hosted   against a hosted project
#
# For --hosted, set these first. None of them is a secret:
#   WARMLY_SMOKE_SUPABASE_URL      the project URL
#   WARMLY_SMOKE_PUBLISHABLE_KEY   the publishable key (never the secret key)
#   WARMLY_SMOKE_ADDRESS           an address you can read, with {tag} in it,
#                                  for example me+{tag}@example.com
# A hosted run stops twice and asks you to paste a link from an email.
#
# Both need a PostgreSQL the API can use: WARMLY_DATABASE_URL, or the
# development database of the README if it is unset.
#
# Exit codes: 0 every step passed, 1 a step failed, 2 it could not run.
# See docs/runbooks/sign-in-smoke-test.md.
set -euo pipefail

cd "$(dirname "$0")/.."

MODE="local"
case "${1:-}" in
"") ;;
--hosted) MODE="hosted" ;;
*)
    echo "Usage: $0 [--hosted]" >&2
    exit 64
    ;;
esac

API_ORIGIN="http://127.0.0.1:8000"
API_PID=""
STACK_UP=""
WORK="$(mktemp -d)"

could_not_run() {
    echo "sign-in smoke test: could not run. $1" >&2
    exit 2
}

cleanup() {
    if [[ -n "$API_PID" ]]; then
        kill "$API_PID" 2>/dev/null || true
        wait "$API_PID" 2>/dev/null || true
    fi
    if [[ -n "$STACK_UP" ]]; then
        scripts/auth-stack.sh down >/dev/null 2>&1 || true
    fi
    rm -rf "$WORK"
}
trap cleanup EXIT

if [[ "$MODE" == "hosted" ]]; then
    for name in WARMLY_SMOKE_SUPABASE_URL WARMLY_SMOKE_PUBLISHABLE_KEY WARMLY_SMOKE_ADDRESS; do
        [[ -n "${!name:-}" ]] || could_not_run "$name is not set."
    done
    case "$WARMLY_SMOKE_PUBLISHABLE_KEY" in
    sb_secret_* | *service_role*)
        could_not_run "WARMLY_SMOKE_PUBLISHABLE_KEY looks like a secret key. Use the publishable key."
        ;;
    esac
    PROJECT_URL="${WARMLY_SMOKE_SUPABASE_URL%/}"
    export WARMLY_SMOKE_LINK_FILE="$WORK/link"
    : >"$WARMLY_SMOKE_LINK_FILE"
    chmod 600 "$WARMLY_SMOKE_LINK_FILE"
else
    scripts/auth-stack.sh up
    STACK_UP="yes"
    PROJECT_URL="http://127.0.0.1:54321"
    unset WARMLY_SMOKE_SUPABASE_URL WARMLY_SMOKE_PUBLISHABLE_KEY WARMLY_SMOKE_ADDRESS
fi

if curl -fsS -m 2 "$API_ORIGIN/v1/health" >/dev/null 2>&1; then
    could_not_run "Something is already answering at $API_ORIGIN. Stop it first: this test starts its own API."
fi

echo "Preparing the database and starting the API..."
python -m warmly.db.migrate >/dev/null ||
    could_not_run "The database could not be prepared. Is PostgreSQL running, and is WARMLY_DATABASE_URL right?"
WARMLY_AUTH_ISSUER="$PROJECT_URL/auth/v1" python -m warmly.main >"$WORK/api.log" 2>&1 &
API_PID=$!
for _ in $(seq 1 30); do
    curl -fsS -m 2 "$API_ORIGIN/v1/health" >/dev/null 2>&1 && break
    kill -0 "$API_PID" 2>/dev/null || could_not_run "The API stopped as it started."
    sleep 1
done
curl -fsS -m 2 "$API_ORIGIN/v1/health" >/dev/null 2>&1 ||
    could_not_run "The API did not answer at $API_ORIGIN."

export WARMLY_SMOKE_API_ORIGIN="$API_ORIGIN"
STATUS=0
if [[ "$MODE" == "hosted" ]]; then
    # The test says when it is waiting for a link. What is typed here is
    # handed to it through the file, and never shown or kept.
    npx vitest run -c vitest.live.config.ts &
    TEST_PID=$!
    while kill -0 "$TEST_PID" 2>/dev/null; do
        if IFS= read -r -t 1 pasted; then
            printf '%s\n' "$pasted" >"$WARMLY_SMOKE_LINK_FILE"
        fi
    done
    wait "$TEST_PID" || STATUS=1
else
    npx vitest run -c vitest.live.config.ts || STATUS=1
fi

# Stop what was started before saying how it went. The trap is for the
# ways out above; it does nothing more after this.
cleanup
trap - EXIT

if [[ "$STATUS" -eq 0 ]]; then
    echo "Sign-in smoke test passed against $PROJECT_URL."
else
    echo "Sign-in smoke test FAILED against $PROJECT_URL." >&2
fi
exit "$STATUS"
