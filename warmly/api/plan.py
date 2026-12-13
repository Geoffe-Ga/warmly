"""The Workshop plan a Creekmasons account needs to use Warmly (ADR-0018).

Clerk Billing lists an account's features in its session token. A route that
depends on :func:`require_plan` refuses an account whose token does not hold
the feature. Every account is a Creekmasons account (ADR-0019), so every
account needs it, or access the Workshop's owner granted in its place
(ADR-0021). The verifier reads both; this module only asks it.

The answer is ``403`` with the code ``billing.plan_required``, not ``402``:
RFC 9110 keeps 402 for future use and gives it no meaning clients can rely
on, while 403 says exactly this: the caller is known and is not allowed to do
this. It is not a ``401``, so the client keeps its session.
"""

from http import HTTPStatus
from typing import Any

from warmly.api.errors import ProblemError
from warmly.auth.dependency import CurrentOwner
from warmly.schemas.problem import Problem

# "Plan" in these names means "a plan, or a grant in its place" (ADR-0021).
# The code is part of the API's contract, so it keeps its first name.
PLAN_REQUIRED_CODE = "billing.plan_required"

# The OpenAPI entry for every route that needs the plan.
PLAN_REQUIRED_RESPONSES: dict[int | str, dict[str, Any]] = {
    403: {
        "model": Problem,
        "description": (
            "billing.plan_required: the Creekmasons account has no active "
            "Workshop plan that includes Warmly, and the Workshop's owner "
            "has not granted it access"
        ),
    }
}


async def require_plan(owner: CurrentOwner) -> None:
    """Refuse an account with neither a plan that includes Warmly nor a grant.

    Args:
        owner: The verified account.

    Raises:
        ProblemError: 403 ``billing.plan_required`` if the account has
            neither.
    """
    if not owner.may_use:
        raise ProblemError(HTTPStatus.FORBIDDEN, PLAN_REQUIRED_CODE)
