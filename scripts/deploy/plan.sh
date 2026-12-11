#!/usr/bin/env bash
# Decide what the deploy workflow does (issue 61; ADR-0011; PRD §10).
#
# The workflow's first job runs this, and every later job follows its
# answer, written to $GITHUB_OUTPUT:
#   deploy=true|false  whether to deploy to production
#   sha=<commit>       the commit to build and deploy, empty if none
#   reason=<text>      why, in words, for the run's log
#
# Warmly has one environment, production (ADR-0011, amended 2026-12-11).
#
# Deploy only a commit on this repository's main:
#   - workflow_run: CI ran for a push to main in this repository and
#     succeeded. The commit is the one CI tested.
#   - workflow_dispatch: the workflow was started by hand on main.
# Anything else (a pull request, a fork, another branch, a red CI) deploys
# nothing, and so does every run until PRODUCTION_ENABLED, the repository
# variable production_enabled, is exactly "true".
#
# Inputs, from the workflow's context: EVENT_NAME, REPOSITORY, REF, SHA,
# and for workflow_run RUN_EVENT, RUN_CONCLUSION, RUN_HEAD_BRANCH,
# RUN_HEAD_REPOSITORY, RUN_HEAD_SHA. PRODUCTION_ENABLED may be unset.
#
# Exit codes: 0 an answer was written (deploying or not), 2 it could not
# decide (no GITHUB_OUTPUT, or the commit is not a full hash).
set -euo pipefail

could_not_run() {
    echo "deploy plan: could not decide. $1" >&2
    exit 2
}

[[ -n "${GITHUB_OUTPUT:-}" ]] || could_not_run "GITHUB_OUTPUT is not set."

deploy="false"
sha=""
reason=""

case "${EVENT_NAME:-}" in
workflow_run)
    sha="${RUN_HEAD_SHA:-}"
    if [[ "${RUN_EVENT:-}" != "push" ]]; then
        reason="CI ran for an event other than a push"
    elif [[ "${RUN_HEAD_REPOSITORY:-}" != "${REPOSITORY:-}" ]]; then
        reason="the commit is not in this repository"
    elif [[ "${RUN_HEAD_BRANCH:-}" != "main" ]]; then
        reason="the commit is not on main"
    elif [[ "${RUN_CONCLUSION:-}" != "success" ]]; then
        reason="CI did not succeed"
    else
        deploy="true"
        reason="CI succeeded on main"
    fi
    ;;
workflow_dispatch)
    sha="${SHA:-}"
    if [[ "${REF:-}" == "refs/heads/main" ]]; then
        deploy="true"
        reason="started by hand on main"
    else
        reason="started by hand on a ref other than main"
    fi
    ;;
*)
    reason="this event never deploys"
    ;;
esac

if [[ "$deploy" == "true" && "${PRODUCTION_ENABLED:-}" != "true" ]]; then
    deploy="false"
    reason="production is switched off"
fi

# Only values this script checked are written: GITHUB_OUTPUT is read as
# lines, so nothing taken from the event goes in unless it is a hash.
if [[ "$deploy" != "true" ]]; then
    sha=""
else
    [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || could_not_run "The commit is not a full hash."
fi

{
    echo "deploy=$deploy"
    echo "sha=$sha"
    echo "reason=$reason"
} >> "$GITHUB_OUTPUT"
echo "Deploy to production: $deploy ($reason)."
