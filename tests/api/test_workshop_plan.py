"""A Creekmasons account needs a Workshop plan to use Warmly's API (ADR-0018).

PRD §8, SEC-006. Clerk Billing lists the account's features in the session
token; without ``u:<feature>`` every signed-in route but the few a person
needs to see and secure their account answers ``403 billing.plan_required``.
Warmly's own (Supabase) accounts are never gated.
"""

import time
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from tests.api.cases import CASES, Case
from tests.api.conftest import (
    FakeDatabase,
    InMemoryDeviceStore,
    InMemoryEnrollmentStore,
    InMemoryRecoveryStore,
    InMemoryRequestCounters,
    InMemorySyncStore,
)
from tests.auth.devices import DEVICE_ID, OTHER_DEVICE_ID, DeviceAuth, TestDevice
from tests.auth.jwks_server import serving
from tests.auth.tokens import (
    AUDIENCE,
    CLERK_FEATURE,
    CLERK_ISSUER,
    CLERK_PARTY,
    CLERK_USER_ID,
    ISSUER,
    Signer,
    clerk_signer,
)
from warmly.api.errors import PROBLEM_MEDIA_TYPE
from warmly.app import create_app
from warmly.auth.clerk import ClerkTokenVerifier, clerk_owner_id
from warmly.auth.issuers import IssuerVerifiers
from warmly.auth.keys import StaticKeySource
from warmly.auth.verifier import TokenVerifier
from warmly.config import load_settings

CLERK_OWNER = str(clerk_owner_id(CLERK_ISSUER, CLERK_USER_ID))
CLERK = clerk_signer()

# The signed-in routes a Creekmasons account may use without a plan, and why.
# Health and readiness are public and need no token at all.
PLAN_EXEMPT_ROUTES = {
    # Manage Devices still lists the account's devices, so the person can
    # see what can reach their account.
    ("GET", "/v1/devices"),
    # A lost or stolen device can always be revoked: security is never
    # behind a payment.
    ("POST", f"/v1/devices/{DEVICE_ID}/revoke"),
}
PUBLIC_ROUTES = {("GET", "/v1/health"), ("GET", "/v1/ready")}
GATED_CASES = [
    case
    for case in CASES
    if (case.method, case.path) not in PLAN_EXEMPT_ROUTES | PUBLIC_ROUTES
]
EXEMPT_CASES = [c for c in CASES if (c.method, c.path) in PLAN_EXEMPT_ROUTES]


@pytest.fixture
def owner_device() -> TestDevice:
    """Return the Creekmasons account's registered device."""
    return TestDevice()


# The application's clock, so the five-minute window can be judged exactly.
ISSUED_AT = int(time.time())


@pytest.fixture
def clock() -> list[float]:
    """Return the application's clock, set to when the test token is issued."""
    return [float(ISSUED_AT)]


@pytest.fixture
def clerk_app(
    signer: Signer,
    recovery_store: InMemoryRecoveryStore,
    enrollment_store: InMemoryEnrollmentStore,
    sync_store: InMemorySyncStore,
    owner_device: TestDevice,
    clock: list[float],
) -> FastAPI:
    """Return an application trusting both issuers, with two Clerk devices."""
    devices = InMemoryDeviceStore()
    devices.add(CLERK_OWNER, owner_device)
    devices.add(CLERK_OWNER, TestDevice(device_id=OTHER_DEVICE_ID))
    verifier = IssuerVerifiers(
        [
            TokenVerifier(
                issuer=ISSUER, audience=AUDIENCE, keys=StaticKeySource([signer.jwk()])
            ),
            ClerkTokenVerifier(
                issuer=CLERK_ISSUER,
                authorized_parties=(CLERK_PARTY,),
                required_feature=CLERK_FEATURE,
                keys=StaticKeySource([CLERK.jwk()]),
            ),
        ]
    )
    return create_app(
        database=FakeDatabase(),
        token_verifier=verifier,
        recovery_store=recovery_store,
        device_store=devices,
        enrollment_store=enrollment_store,
        sync_store=sync_store,
        request_counters=InMemoryRequestCounters(),
        clock=lambda: clock[0],
    )


class _ClockAuth(DeviceAuth):
    """Signs with the application's clock, not the wall clock."""

    def __init__(self, device: TestDevice, clock: list[float]) -> None:
        """Sign as ``device`` at the time ``clock`` shows."""
        super().__init__(device)
        self.clock = clock

    def auth_flow(self, request: Any) -> Any:
        """Add signature headers for the application's current time."""
        target = request.url.raw_path.decode("ascii")
        request.headers.update(
            self.device.headers(
                request.method, target, request.content, timestamp=int(self.clock[0])
            )
        )
        yield request


def _client(
    app: FastAPI, device: TestDevice, clock: list[float] | None = None, **claims: Any
) -> TestClient:
    """Return a client signed in with a Clerk token, signing as ``device``."""
    token = CLERK.token(**{"iat": ISSUED_AT, "nbf": ISSUED_AT - 10} | claims)
    client = TestClient(app, headers={"Authorization": f"Bearer {token}"})
    client.auth = DeviceAuth(device) if clock is None else _ClockAuth(device, clock)
    return client


def _send(client: TestClient, case: Case) -> Any:
    """Send one documented request."""
    return client.request(case.method, case.path, json=case.body)


def test_every_exempt_route_is_a_documented_route() -> None:
    """A stale exemption fails here instead of hiding."""
    assert {(case.method, case.path) for case in CASES} >= PLAN_EXEMPT_ROUTES


@pytest.mark.parametrize("case", GATED_CASES, ids=lambda c: f"{c.method} {c.path}")
def test_a_creekmasons_account_without_the_plan_is_refused(
    clerk_app: FastAPI, owner_device: TestDevice, case: Case
) -> None:
    """Every signed-in route not listed as exempt needs the plan.

    The cases are every documented route, so a new route is gated here
    without anyone remembering to add it.
    """
    response = _send(_client(clerk_app, owner_device, fea="u:other"), case)

    assert response.status_code == 403, response.text
    assert response.headers["content-type"] == PROBLEM_MEDIA_TYPE
    problem = response.json()
    assert (problem["status"], problem["code"]) == (403, "billing.plan_required")


@pytest.mark.parametrize("case", EXEMPT_CASES, ids=lambda c: f"{c.method} {c.path}")
def test_status_and_security_routes_need_no_plan(
    clerk_app: FastAPI, owner_device: TestDevice, case: Case
) -> None:
    """Seeing and revoking devices still works after a plan lapses."""
    response = _send(_client(clerk_app, owner_device, fea=""), case)

    assert response.status_code == 200, response.text


def test_a_creekmasons_account_with_the_plan_syncs(
    clerk_app: FastAPI, owner_device: TestDevice
) -> None:
    """With ``u:warmly`` the account is an ordinary account."""
    client = _client(clerk_app, owner_device)

    assert client.get("/v1/sync/changes?cursor=0").status_code == 200


def test_a_missing_plan_is_not_a_sign_in_failure(
    clerk_app: FastAPI, owner_device: TestDevice
) -> None:
    """The client keeps its session: 403 with no challenge, not 401."""
    response = _client(clerk_app, owner_device, fea="").get("/v1/sync/changes?cursor=0")

    assert response.status_code == 403
    assert "www-authenticate" not in response.headers


@pytest.mark.parametrize(("minutes", "status"), [(0, 200), (5, 200), (6, 403)])
def test_revoking_needs_a_first_factor_in_the_last_five_minutes(
    clerk_app: FastAPI,
    owner_device: TestDevice,
    clock: list[float],
    minutes: int,
    status: int,
) -> None:
    """The same rule as for a password: ``fva[0]`` of at most five minutes.

    Judged when the token is issued; ``fva`` counts whole minutes.
    """
    response = _client(clerk_app, owner_device, clock, fva=[minutes, -1]).post(
        f"/v1/devices/{OTHER_DEVICE_ID}/revoke"
    )

    assert response.status_code == status, response.text
    if status == 403:
        assert response.json()["code"] == "auth.reauthentication_required"


def test_the_window_runs_on_from_when_the_token_was_issued(
    clerk_app: FastAPI, owner_device: TestDevice, clock: list[float]
) -> None:
    """Five minutes at issue plus one second later is too late."""
    clock[0] += 1
    response = _client(clerk_app, owner_device, clock, fva=[5, -1]).post(
        f"/v1/devices/{OTHER_DEVICE_ID}/revoke"
    )

    assert response.json()["code"] == "auth.reauthentication_required"


def test_an_unverified_factor_age_cannot_revoke(
    clerk_app: FastAPI, owner_device: TestDevice
) -> None:
    """``-1`` means the factor was never verified, so it is never recent."""
    response = _client(clerk_app, owner_device, fva=[-1, -1]).post(
        f"/v1/devices/{OTHER_DEVICE_ID}/revoke"
    )

    assert response.json()["code"] == "auth.reauthentication_required"


def test_a_supabase_account_is_never_gated(clerk_app: FastAPI, signer: Signer) -> None:
    """Warmly's own accounts are invite-only and carry no plan claims."""
    response = TestClient(clerk_app).get(
        "/v1/recovery-envelope", headers={"Authorization": f"Bearer {signer.token()}"}
    )

    assert response.status_code == 200


def test_the_configured_api_trusts_the_clerk_issuer_and_fails_closed() -> None:
    """Built from settings, a Clerk token reaches the Clerk instance's keys.

    No instance is reachable here, so the answer is 503: the keys could not
    be fetched.
    """
    settings = load_settings(
        {
            "WARMLY_AUTH_ISSUER": "http://127.0.0.1:9/auth/v1",
            "WARMLY_CLERK_ISSUER": "http://127.0.0.1:9",
            "WARMLY_CLERK_AUTHORIZED_PARTIES": CLERK_PARTY,
        }
    )
    client = TestClient(create_app(settings, database=FakeDatabase()))
    token = CLERK.token(iss="http://127.0.0.1:9")

    response = client.get("/v1/devices", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 503
    assert response.json()["code"] == "auth.unavailable"


def test_the_configured_api_refuses_a_clerk_token_naming_another_instance() -> None:
    """A key the configured instance publishes does not vouch for another.

    Both issuers' key sets are really fetched, from a loopback server. The
    token is signed with the configured instance's key but names an
    instance that is not configured.
    """
    # A Clerk issuer is a bare origin, so its key set is at the root.
    published = {"/auth/v1": [Signer().jwk()], "": [CLERK.jwk()]}
    with serving(published) as origin:
        settings = load_settings(
            {
                "WARMLY_AUTH_ISSUER": origin + "/auth/v1",
                "WARMLY_CLERK_ISSUER": origin,
                "WARMLY_CLERK_AUTHORIZED_PARTIES": CLERK_PARTY,
            }
        )
        client = TestClient(create_app(settings, database=FakeDatabase()))

        response = client.get(
            "/v1/devices", headers={"Authorization": f"Bearer {CLERK.token()}"}
        )

    assert response.status_code == 401
    assert response.json()["code"] == "auth.invalid_token"


def test_without_clerk_settings_a_clerk_token_is_refused() -> None:
    """Unset means off: no key set of the instance is ever consulted.

    The Supabase key set is really fetched, from a loopback server; it does
    not publish the Clerk key, so the token is refused.
    """
    with serving({"/auth/v1": [Signer().jwk()]}) as origin:
        settings = load_settings({"WARMLY_AUTH_ISSUER": origin + "/auth/v1"})
        client = TestClient(create_app(settings, database=FakeDatabase()))

        response = client.get(
            "/v1/devices", headers={"Authorization": f"Bearer {CLERK.token()}"}
        )

    assert response.status_code == 401
    assert response.json()["code"] == "auth.invalid_token"
