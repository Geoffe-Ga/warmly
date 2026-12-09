#!/usr/bin/env bash
# Release the built API image to an environment's Fly.io app (issue 61;
# ADR-0011).
#
# Usage:
#   scripts/deploy/deploy-api.sh development|production
#
# Needs:
#   FLY_APP             the environment's Fly app (GitHub variable)
#   FLY_API_TOKEN       a deploy token for that app only (GitHub
#                       environment secret); read by flyctl, never printed
#   IMAGE               the image the build job made, warmly-api:<commit>
#   IMAGE_ID            the ID the build job reported for it
#   WARMLY_AUTH_ISSUER  the environment's token issuer (GitHub variable)
# Passed on only when set (unset means the feature is off), added by the
# Creekmasons sign-in work:
#   WARMLY_CLERK_ISSUER, WARMLY_CLERK_AUTHORIZED_PARTIES,
#   WARMLY_CLERK_REQUIRED_FEATURE
#
# The image is checked to be the very one the build made (build once,
# promote the same artefact), pushed to the app's own path in Fly's
# registry and deployed with the environment's config,
# deploy/fly/<environment>.toml, which sets WARMLY_ENV=production. The
# database URL is a Fly secret of the app and never passes through here.
#
# Exit codes: 0 deployed, 1 refused or a step failed, 2 not configured,
# 64 wrong usage.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
"$HERE/check-target.sh" "$@"
ENVIRONMENT="$1"
CONFIG="deploy/fly/$ENVIRONMENT.toml"
OPTIONAL=(WARMLY_CLERK_ISSUER WARMLY_CLERK_AUTHORIZED_PARTIES WARMLY_CLERK_REQUIRED_FEATURE)

not_configured() {
    echo "API deploy: not configured. $1" >&2
    exit 2
}

for name in FLY_APP FLY_API_TOKEN IMAGE IMAGE_ID WARMLY_AUTH_ISSUER; do
    [[ -n "${!name:-}" ]] || not_configured "$name is not set."
done
[[ "$FLY_APP" =~ ^[a-z0-9][a-z0-9-]*$ ]] || not_configured "FLY_APP is not a Fly app name."
[[ "$IMAGE" =~ ^warmly-api:[0-9a-f]{40}$ ]] ||
    not_configured "IMAGE must be warmly-api:<commit>."

actual="$(docker image inspect --format '{{.Id}}' "$IMAGE")" || exit 1
if [[ "$actual" != "$IMAGE_ID" ]]; then
    echo "API deploy: refused. $IMAGE is not the image the build made." >&2
    exit 1
fi

REMOTE="registry.fly.io/$FLY_APP:${IMAGE#warmly-api:}"
flyctl auth docker
docker tag "$IMAGE" "$REMOTE"
docker push "$REMOTE"

arguments=(deploy --app "$FLY_APP" --config "$CONFIG" --image "$REMOTE"
    --env "WARMLY_AUTH_ISSUER=$WARMLY_AUTH_ISSUER")
for name in "${OPTIONAL[@]}"; do
    if [[ -n "${!name:-}" ]]; then
        arguments+=(--env "$name=${!name}")
    fi
done
flyctl "${arguments[@]}"
