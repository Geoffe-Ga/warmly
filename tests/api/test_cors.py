"""The API answers cross-origin requests from the app's origin only (ADR-0020).

The PWA is served from one origin and calls the API on another, so the
browser asks first (a preflight) and then reads each answer only if the API
allows the app's origin. Exactly one origin is allowed, with only the
methods and request headers the app sends and the one response header it
reads. No credentials (cookies) are ever allowed (PRD SEC-007).
"""

import httpx2 as httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from tests.api.conftest import (
    FakeDatabase,
    InMemoryDeviceStore,
    InMemoryEnrollmentStore,
    InMemoryRecoveryStore,
    InMemoryRequestCounters,
    InMemorySyncStore,
)
from tests.auth.devices import DeviceAuth, TestDevice
from tests.auth.tokens import Signer, verifier
from warmly.api.rate_limit import RateLimits
from warmly.app import create_app
from warmly.config import Settings
from warmly.middleware.body_limit import MAX_BODY_BYTES
from warmly.middleware.cors import (
    ALLOWED_METHODS,
    ALLOWED_REQUEST_HEADERS,
    EXPOSED_RESPONSE_HEADERS,
    MAX_AGE_SECONDS,
)
from warmly.middleware.security_headers import SECURITY_HEADERS

APP = "https://warmly.example.test"
OTHER = "https://evil.example.test"
CHANGES = "/v1/sync/changes"
SIGNED_HEADERS = (
    "authorization,content-type,warmly-device,warmly-nonce,warmly-signature,"
    "warmly-sync-version,warmly-timestamp"
)
ALLOW_HEADERS = (
    "access-control-allow-origin",
    "access-control-allow-methods",
    "access-control-allow-headers",
    "access-control-allow-credentials",
    "access-control-expose-headers",
    "access-control-max-age",
)


def _settings(app_origin: str | None) -> Settings:
    """Settings that only say which origin the app is on."""
    return Settings(
        environment="test", database_url="postgresql://unused", app_origin=app_origin
    )


def _app(
    signer: Signer,
    device_store: InMemoryDeviceStore,
    counters: InMemoryRequestCounters,
    *,
    app_origin: str | None = APP,
    limits: RateLimits | None = None,
) -> FastAPI:
    """An application whose app is on ``app_origin``."""
    return create_app(
        _settings(app_origin),
        database=FakeDatabase(),
        token_verifier=verifier(signer),
        recovery_store=InMemoryRecoveryStore(),
        device_store=device_store,
        enrollment_store=InMemoryEnrollmentStore(),
        sync_store=InMemorySyncStore(),
        request_counters=counters,
        rate_limits=limits,
    )


@pytest.fixture
def cors_app(
    signer: Signer,
    device_store: InMemoryDeviceStore,
    request_counters: InMemoryRequestCounters,
) -> FastAPI:
    """The API with the app on ``APP``."""
    return _app(signer, device_store, request_counters)


@pytest.fixture
def anonymous(cors_app: FastAPI) -> TestClient:
    """A client that sends no credentials."""
    return TestClient(cors_app)


@pytest.fixture
def signed(cors_app: FastAPI, signer: Signer, device: TestDevice) -> TestClient:
    """A client signed in on the test owner's device, as the app is."""
    client = TestClient(cors_app, headers={"Authorization": f"Bearer {signer.token()}"})
    client.auth = DeviceAuth(device)
    return client


def _preflight(
    client: TestClient,
    origin: str,
    method: str = "POST",
    headers: str = SIGNED_HEADERS,
    path: str = CHANGES,
) -> httpx.Response:
    """Send what a browser sends before a cross-origin request."""
    return client.options(
        path,
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": method,
            "Access-Control-Request-Headers": headers,
        },
    )


def _cors_headers(response: httpx.Response) -> dict[str, str]:
    """The CORS response headers a response carries."""
    found = response.headers
    return {name: found[name] for name in ALLOW_HEADERS if name in found}


def test_the_allowlists_are_what_the_app_sends_and_reads() -> None:
    """Methods, request headers and exposed headers, and nothing more.

    The request headers are the token, the JSON content type, the four
    device-signature headers (ADR-0005) and the sync version (ADR-0006).
    The app reads one response header, ``Warmly-Sync-Max``, on a version
    refusal. ``DELETE`` is absent: no route takes it.
    """
    assert ALLOWED_METHODS == ("GET", "POST", "PUT", "PATCH")
    assert ALLOWED_REQUEST_HEADERS == (
        "Authorization",
        "Content-Type",
        "Warmly-Device",
        "Warmly-Timestamp",
        "Warmly-Nonce",
        "Warmly-Signature",
        "Warmly-Sync-Version",
    )
    assert EXPOSED_RESPONSE_HEADERS == ("Warmly-Sync-Max",)
    assert MAX_AGE_SECONDS == 7200


def test_every_header_the_contract_takes_is_allowed(cors_app: FastAPI) -> None:
    """A header parameter added to a route must be added to the allowlist too."""
    allowed = {name.lower() for name in ALLOWED_REQUEST_HEADERS}
    taken = {
        parameter["name"].lower()
        for path in cors_app.openapi()["paths"].values()
        for operation in path.values()
        for parameter in operation.get("parameters", [])
        if parameter["in"] == "header"
    }

    assert taken
    assert taken <= allowed


def test_the_allowed_methods_are_the_ones_the_contract_takes(cors_app: FastAPI) -> None:
    """A method added to a route must be allowed; one no route takes must not be."""
    taken = {
        method.upper()
        for path in cors_app.openapi()["paths"].values()
        for method in path
    }

    assert taken == set(ALLOWED_METHODS)


@pytest.mark.parametrize("method", ALLOWED_METHODS)
def test_a_preflight_from_the_app_is_allowed(
    anonymous: TestClient, method: str
) -> None:
    """The browser may send the request, with the signing headers, from the app."""
    response = _preflight(anonymous, APP, method=method)

    assert response.status_code == 204
    assert response.content == b""
    assert _cors_headers(response) == {
        "access-control-allow-origin": APP,
        "access-control-allow-methods": "GET, POST, PUT, PATCH",
        "access-control-allow-headers": (
            "Authorization, Content-Type, Warmly-Device, Warmly-Timestamp, "
            "Warmly-Nonce, Warmly-Signature, Warmly-Sync-Version"
        ),
        "access-control-max-age": "7200",
    }
    assert response.headers["vary"] == "Origin"


def test_a_preflight_asking_for_fewer_headers_is_allowed(anonymous: TestClient) -> None:
    """A GET without a body sends no content type; nothing asked is fine too."""
    for headers in ("authorization", "", "AUTHORIZATION, Warmly-Sync-Version"):
        response = _preflight(anonymous, APP, method="GET", headers=headers)

        assert response.status_code == 204
        assert response.headers["access-control-allow-origin"] == APP


@pytest.mark.parametrize(
    "origin",
    [
        OTHER,
        "null",
        f"{APP}.evil.example",
        APP.replace("https", "http"),
        f"{APP}/",
        # The same origin in other letter case: compared exactly, so refused.
        APP.upper(),
        APP.replace("warmly", "Warmly"),
    ],
)
def test_a_preflight_from_any_other_origin_gets_no_allow_headers(
    anonymous: TestClient, origin: str
) -> None:
    """The browser then refuses to send the request at all."""
    response = _preflight(anonymous, origin)

    assert response.status_code == 403
    assert response.json()["code"] == "cors.refused"
    assert not _cors_headers(response)
    assert response.headers["vary"] == "Origin"


@pytest.mark.parametrize(
    ("method", "headers"),
    [
        ("DELETE", "authorization"),
        ("TRACE", ""),
        ("POST", "authorization,cookie"),
        ("POST", "authorization,x-forwarded-for"),
    ],
)
def test_a_preflight_for_a_method_or_header_the_app_never_sends_is_refused(
    anonymous: TestClient, method: str, headers: str
) -> None:
    """Even from the app's origin, only what the app sends is allowed."""
    response = _preflight(anonymous, APP, method=method, headers=headers)

    assert response.status_code == 403
    assert not _cors_headers(response)


def test_a_preflight_never_reaches_a_route_or_the_rate_limit(
    signer: Signer,
    device_store: InMemoryDeviceStore,
    device: TestDevice,
) -> None:
    """Preflights carry no token, so they must not count against an account.

    With a limit of one request a minute, many preflights leave that one
    request for the real call; the next is refused, and the refusal is
    still readable by the app, Retry-After included.
    """
    counters = InMemoryRequestCounters()
    app = _app(
        signer,
        device_store,
        counters,
        limits=RateLimits(per_account=1, per_device=1, window_seconds=60),
    )
    client = TestClient(app, headers={"Authorization": f"Bearer {signer.token()}"})
    client.auth = DeviceAuth(device)

    for _ in range(5):
        assert _preflight(client, APP, method="GET").status_code == 204
    assert not counters.counts
    first = client.get(CHANGES, headers={"Origin": APP, "Warmly-Sync-Version": "1"})
    second = client.get(CHANGES, headers={"Origin": APP, "Warmly-Sync-Version": "1"})

    assert first.status_code == 200
    assert second.status_code == 429
    assert second.headers["access-control-allow-origin"] == APP
    assert "retry-after" in second.headers


def test_a_signed_request_from_the_app_is_readable(signed: TestClient) -> None:
    """The answer carries the app's origin and the one header it reads."""
    response = signed.get(CHANGES, headers={"Origin": APP, "Warmly-Sync-Version": "1"})

    assert response.status_code == 200
    assert _cors_headers(response) == {
        "access-control-allow-origin": APP,
        "access-control-expose-headers": "Warmly-Sync-Max",
    }
    assert response.headers["vary"] == "Origin"


@pytest.mark.parametrize(
    ("method", "path", "status", "body"),
    [
        # No token: the app must still see it was signed out.
        ("GET", CHANGES, 401, b""),
        ("GET", "/v1/nope", 404, b""),
        # Refused by the body limit, before the application.
        ("POST", "/v1/sync/operations", 413, b"x" * (MAX_BODY_BYTES + 1)),
    ],
)
def test_refusals_are_readable_by_the_app_too(
    anonymous: TestClient, method: str, path: str, status: int, body: bytes
) -> None:
    """Errors are answers; the app must be able to read why it was refused."""
    response = anonymous.request(method, path, headers={"Origin": APP}, content=body)

    assert response.status_code == status
    assert response.headers["access-control-allow-origin"] == APP
    for name, value in SECURITY_HEADERS.items():
        assert response.headers[name] == value


def test_a_version_refusal_exposes_the_newest_version(
    cors_app: FastAPI, signer: Signer, device: TestDevice
) -> None:
    """The app tells "update the app" from "the server is behind" by this header."""
    headers = device.headers("GET", CHANGES, b"") | {
        "Warmly-Sync-Version": "99",
        "Origin": APP,
        "Authorization": f"Bearer {signer.token()}",
    }

    response = TestClient(cors_app).get(CHANGES, headers=headers)

    assert response.status_code == 426
    assert "Warmly-Sync-Max" in response.headers["access-control-expose-headers"]
    assert response.headers["warmly-sync-max"]


def test_a_request_from_another_origin_gets_no_cors_headers(signed: TestClient) -> None:
    """The browser hides the answer from that page; the request is judged as usual."""
    response = signed.get(
        CHANGES, headers={"Origin": OTHER, "Warmly-Sync-Version": "1"}
    )

    assert not _cors_headers(response)
    assert response.headers["vary"] == "Origin"


def test_credentials_are_never_allowed(anonymous: TestClient) -> None:
    """The token and the signature are the only credentials: never cookies."""
    for response in (
        _preflight(anonymous, APP),
        anonymous.get("/v1/health", headers={"Origin": APP}),
    ):
        assert "access-control-allow-credentials" not in response.headers


def test_without_an_app_origin_no_cors_header_is_ever_sent(
    signer: Signer,
    device_store: InMemoryDeviceStore,
    request_counters: InMemoryRequestCounters,
) -> None:
    """Development and the tests serve the app beside the API: no CORS at all.

    A preflight then reaches the router like any other ``OPTIONS`` request.
    """
    client = TestClient(_app(signer, device_store, request_counters, app_origin=None))

    preflight = _preflight(client, APP)
    health = client.get("/v1/health", headers={"Origin": APP})

    assert preflight.status_code == 405
    assert not _cors_headers(preflight)
    assert not _cors_headers(health)
    assert "vary" not in health.headers


def test_an_options_request_that_is_not_a_preflight_reaches_the_router(
    anonymous: TestClient,
) -> None:
    """Without Access-Control-Request-Method it is an ordinary request."""
    response = anonymous.options("/v1/health", headers={"Origin": APP})

    assert response.status_code == 405
    assert response.headers["access-control-allow-origin"] == APP


def test_an_options_request_to_a_private_route_is_no_way_past_sign_in(
    anonymous: TestClient, signed: TestClient
) -> None:
    """Only a preflight is answered here; anything else meets the router.

    An ``OPTIONS`` without ``Access-Control-Request-Method`` to a private
    route gets the router's own answer, and the route's method still
    needs a signed-in caller.
    """
    options = anonymous.options(CHANGES, headers={"Origin": APP})
    unsigned = anonymous.get(CHANGES, headers={"Origin": APP})

    assert options.status_code == 405
    assert not options.content or "changes" not in options.json()
    assert unsigned.status_code == 401
    assert signed.options(CHANGES, headers={"Origin": APP}).status_code == 405


def test_the_app_still_starts_and_stops_with_cors_in_front(
    signer: Signer,
    device_store: InMemoryDeviceStore,
    request_counters: InMemoryRequestCounters,
) -> None:
    """Startup and shutdown pass through untouched: the pool opens and closes."""
    database = FakeDatabase()
    app = create_app(
        _settings(APP),
        database=database,
        token_verifier=verifier(signer),
        recovery_store=InMemoryRecoveryStore(),
        device_store=device_store,
        enrollment_store=InMemoryEnrollmentStore(),
        sync_store=InMemorySyncStore(),
        request_counters=request_counters,
    )

    with TestClient(app) as client:
        assert client.get("/v1/health").status_code == httpx.codes.OK

    assert database.events == ["open", "close"]
