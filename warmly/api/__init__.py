"""HTTP routers for the Warmly API, mounted under ``/v1``."""

from collections.abc import Mapping

from fastapi import APIRouter, Depends

from warmly.api import devices, enrollment, recovery, sync
from warmly.api.health import ReadinessCheck, build_health_router
from warmly.api.plan import PLAN_REQUIRED_RESPONSES, require_plan
from warmly.api.rate_limit import limit_requests

API_PREFIX = "/v1"


def build_api_router(readiness_checks: Mapping[str, ReadinessCheck]) -> APIRouter:
    """Assemble every ``/v1`` router.

    Args:
        readiness_checks: Named dependency checks for the readiness route.

    Returns:
        A router containing the complete versioned API surface.
    """
    router = APIRouter(prefix=API_PREFIX)
    router.include_router(build_health_router(readiness_checks))
    # Every route that needs a signed-in caller is rate limited. Health and
    # readiness are not: they carry no account to count against.
    limited = [Depends(limit_requests)]
    # A Creekmasons account also needs a Workshop plan (ADR-0018). The
    # devices router applies it route by route: seeing and revoking devices
    # never needs a plan.
    for gated in (sync.router, enrollment.router, recovery.router):
        router.include_router(
            gated,
            dependencies=[*limited, Depends(require_plan)],
            responses=PLAN_REQUIRED_RESPONSES,
        )
    router.include_router(devices.router, dependencies=limited)
    return router
