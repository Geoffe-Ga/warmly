#!/usr/bin/env bash
# Start or stop a real Supabase Auth server on this machine (issue 78).
#
# Usage: scripts/auth-stack.sh up | down | status
#
# "up" makes a throwaway signing key and throwaway passwords, starts the
# stack in supabase/local-auth/compose.yaml and waits until it answers.
# They are handed to the stack and to nothing else: none is written to a
# file. "down" stops the stack and deletes everything it held.
#
# Needs Docker with the compose plugin. Exit code 2 means it could not
# run, which is not the same as a check failing.
set -euo pipefail

cd "$(dirname "$0")/.."
COMPOSE=(docker compose -f supabase/local-auth/compose.yaml)
PROJECT_URL="http://127.0.0.1:54321"
MAIL_URL="http://127.0.0.1:54324"

need_docker() {
    if ! docker compose version >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
        echo "auth stack: could not run. Docker with the compose plugin is not available." >&2
        exit 2
    fi
}

# An ES256 key pair as a JSON Web Key set, private half included: what the
# auth server signs tokens with. Made new each time; it protects nothing.
signing_keys() {
    node --input-type=module -e '
        import { generateKeyPairSync, randomUUID } from "node:crypto";
        const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
        const jwk = privateKey.export({ format: "jwk" });
        process.stdout.write(JSON.stringify([{
            ...jwk, kid: randomUUID(), alg: "ES256", use: "sig",
            key_ops: ["sign", "verify"],
        }]));
    '
}

random_word() {
    node -e 'process.stdout.write(require("node:crypto").randomBytes(24).toString("hex"))'
}

# What the compose file reads. Made new on every "up"; "down" and "status"
# only need the names to be set.
stack_environment() {
    local password
    password="$(random_word)"
    export WARMLY_SMOKE_DB_PASSWORD="$password"
    export WARMLY_SMOKE_DB_URL="postgres://postgres:${password}@db:5432/postgres?search_path=auth"
    WARMLY_SMOKE_UNUSED_SECRET="$(random_word)"
    export WARMLY_SMOKE_UNUSED_SECRET
    WARMLY_SMOKE_JWT_KEYS="${1:-[]}"
    export WARMLY_SMOKE_JWT_KEYS
}

wait_until_ready() {
    for _ in $(seq 1 60); do
        if curl -fsS -m 2 "$PROJECT_URL/auth/v1/health" >/dev/null 2>&1 &&
            curl -fsS -m 2 "$MAIL_URL/api/v1/info" >/dev/null 2>&1; then
            return 0
        fi
        sleep 1
    done
    echo "auth stack: could not run. It did not answer within a minute." >&2
    "${COMPOSE[@]}" logs --tail 20 auth >&2 || true
    exit 2
}

case "${1:-}" in
up)
    need_docker
    stack_environment "$(signing_keys)"
    "${COMPOSE[@]}" up --detach --wait --quiet-pull
    wait_until_ready
    echo "Auth server:  $PROJECT_URL/auth/v1"
    echo "Mail catcher: $MAIL_URL"
    ;;
down)
    need_docker
    stack_environment
    "${COMPOSE[@]}" down --volumes --remove-orphans
    ;;
status)
    need_docker
    stack_environment
    "${COMPOSE[@]}" ps
    ;;
*)
    echo "Usage: $0 up | down | status" >&2
    exit 64
    ;;
esac
