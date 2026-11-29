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
# Both need a PostgreSQL on this machine that the API can use:
# WARMLY_DATABASE_URL, or the development database of the README if it is
# unset. The run adds the schema to it, so a database anywhere else is
# refused.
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

# Say what kind of key this is, without printing it. The same rule as
# keyKind in tests/live/settings.ts, which checks again.
key_kind() {
    KEY="$1" node -e '
        const key = process.env.KEY ?? "";
        const kind = () => {
            if (key.startsWith("sb_publishable_")) return "publishable";
            if (key.startsWith("sb_secret_")) return "secret";
            const payload = key.split(".")[1];
            if (!key.startsWith("eyJ") || payload === undefined) return "unknown";
            try {
                const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
                return claims.role === "anon" ? "publishable" : "secret";
            } catch {
                return "unknown";
            }
        };
        process.stdout.write(kind());
    '
}

# Whether the database the API would use is on this machine.
database_is_local() {
    python - <<'PY'
import os
import sys
from urllib.parse import urlsplit

from warmly.config import DEV_DATABASE_URL

host = urlsplit(os.environ.get("WARMLY_DATABASE_URL") or DEV_DATABASE_URL).hostname
sys.exit(0 if host in {"127.0.0.1", "localhost", "::1"} else 1)
PY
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

# Before anything is started.
command -v node >/dev/null 2>&1 || could_not_run "node is not on the PATH."
command -v python >/dev/null 2>&1 || could_not_run "python is not on the PATH. Activate the project's virtual environment."
database_is_local ||
    could_not_run "WARMLY_DATABASE_URL is not a database on this machine. This test adds the schema to the database it is given, so it only uses a local one."

if [[ "$MODE" == "hosted" ]]; then
    for name in WARMLY_SMOKE_SUPABASE_URL WARMLY_SMOKE_PUBLISHABLE_KEY WARMLY_SMOKE_ADDRESS; do
        [[ -n "${!name:-}" ]] || could_not_run "$name is not set."
    done
    # A scheme may be written in either case. Spelt out letter by letter
    # so that this also runs on the old bash that macOS ships.
    case "$WARMLY_SMOKE_SUPABASE_URL" in
    [Hh][Tt][Tt][Pp][Ss]://?*) ;;
    *) could_not_run "WARMLY_SMOKE_SUPABASE_URL must be an https address." ;;
    esac
    # Only a key that is plainly the publishable one goes any further. An
    # older project's secret key is a signed token that looks like its
    # publishable one until the role inside it is read, so the role is read.
    [[ "$(key_kind "$WARMLY_SMOKE_PUBLISHABLE_KEY")" == "publishable" ]] ||
        could_not_run "WARMLY_SMOKE_PUBLISHABLE_KEY is not a publishable key. Use the project's publishable (anon) key, never its secret or service-role key."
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
    # The test says when it is waiting for a link. What is pasted here is
    # not echoed (-s), is handed to the test through the file, and is not
    # kept.
    npx vitest run -c vitest.live.config.ts &
    TEST_PID=$!
    while kill -0 "$TEST_PID" 2>/dev/null; do
        READ=0
        IFS= read -r -s -t 1 pasted || READ=$?
        if [[ "$READ" -eq 0 ]]; then
            printf '%s\n' "$pasted" >"$WARMLY_SMOKE_LINK_FILE"
        elif [[ "$READ" -le 128 ]]; then
            # Not a timeout: there is nothing to read from (no terminal).
            # Wait, so this loop does not spin until the test gives up.
            sleep 1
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
