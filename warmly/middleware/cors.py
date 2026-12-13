"""Cross-origin access for the app's origin, and for nothing else (ADR-0020).

The PWA is served from one origin and calls the API on another, so a browser
first asks whether it may (a preflight: ``OPTIONS`` with
``Access-Control-Request-Method``), then shows the page each answer only if
the answer allows the page's origin.

This middleware allows exactly one origin, the configured app origin, and
only what the app needs: the methods its API client uses, the request
headers it sends (the token, the JSON content type, the device signature of
ADR-0005 and the sync version of ADR-0006) and the one response header it
reads (``Warmly-Sync-Max``, on a version refusal). It never allows
credentials: the app sends no cookie, and the token and the signature are
the only proof of who is asking.

A preflight is answered here and never reaches a route, so it is never
authenticated, counted against an account's rate limit or logged with a
route. A preflight from any other origin, or for anything the app never
sends, is refused with no allow headers, so the browser does not send the
request. Every other request goes on as usual; only an answer to the app's
origin carries the headers that let the app read it, refusals included.

Starlette's ``CORSMiddleware`` is not used. It can be configured to allow
credentials, a wildcard or a pattern of origins, and it answers a preflight
by its own rules for matching request headers. Here none of that can be
switched on: one origin, compared exactly, and fixed lists.
"""

from http import HTTPStatus

from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import Response
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from warmly.api.errors import problem_response
from warmly.api.sync import MAX_HEADER, VERSION_HEADER
from warmly.auth.device import (
    DEVICE_HEADER,
    NONCE_HEADER,
    SIGNATURE_HEADER,
    TIMESTAMP_HEADER,
)
from warmly.schemas.problem import Problem

# What the app's API client (src/api/client.ts) may send. No DELETE: no
# route takes it.
ALLOWED_METHODS: tuple[str, ...] = ("GET", "POST", "PUT", "PATCH")
ALLOWED_REQUEST_HEADERS: tuple[str, ...] = (
    "Authorization",
    "Content-Type",
    DEVICE_HEADER,
    TIMESTAMP_HEADER,
    NONCE_HEADER,
    SIGNATURE_HEADER,
    VERSION_HEADER,
)
# The response headers the app reads beyond the ones every page may read.
EXPOSED_RESPONSE_HEADERS: tuple[str, ...] = (MAX_HEADER,)
# How long a browser may reuse a preflight's answer: two hours, the longest
# Chromium honours. The lists change only with a release of the app.
MAX_AGE_SECONDS = 7200

_ALLOWED_METHOD_SET = frozenset(ALLOWED_METHODS)
_ALLOWED_HEADER_SET = frozenset(name.lower() for name in ALLOWED_REQUEST_HEADERS)
_REQUEST_METHOD = "access-control-request-method"
_REQUEST_HEADERS = "access-control-request-headers"


def refused_problem() -> Problem:
    """Describe a preflight the API does not allow.

    Returns:
        A 403 problem with a stable code.
    """
    return Problem(
        title="Cross-origin request refused",
        status=HTTPStatus.FORBIDDEN,
        code="cors.refused",
    )


def _asked_headers(headers: Headers) -> set[str]:
    """The request headers a preflight asks for, in lower case."""
    raw = headers.get(_REQUEST_HEADERS, "")
    return {name.strip().lower() for name in raw.split(",") if name.strip()}


class CorsMiddleware:
    """Allow one origin to call the API from a browser."""

    def __init__(self, app: ASGIApp, origin: str) -> None:
        """Wrap an ASGI application.

        Args:
            app: The application to wrap.
            origin: The exact origin the app is served from
                (``warmly.config.Settings.app_origin``).
        """
        self.app = app
        self.origin = origin
        self._preflight_headers = {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Methods": ", ".join(ALLOWED_METHODS),
            "Access-Control-Allow-Headers": ", ".join(ALLOWED_REQUEST_HEADERS),
            "Access-Control-Max-Age": str(MAX_AGE_SECONDS),
            "Vary": "Origin",
        }

    def _allows(self, headers: Headers) -> bool:
        """Report whether a preflight is from the app and asks for no more."""
        return (
            headers.get("origin") == self.origin
            and headers.get(_REQUEST_METHOD) in _ALLOWED_METHOD_SET
            and _asked_headers(headers) <= _ALLOWED_HEADER_SET
        )

    def _preflight(self, headers: Headers) -> Response:
        """Answer a preflight: allowed, or refused with no allow headers."""
        if self._allows(headers):
            return Response(
                status_code=HTTPStatus.NO_CONTENT, headers=self._preflight_headers
            )
        return problem_response(refused_problem(), headers={"Vary": "Origin"})

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        """Handle one ASGI event stream.

        Args:
            scope: Connection scope.
            receive: Receive channel.
            send: Send channel.
        """
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = Headers(scope=scope)
        origin = headers.get("origin")
        if scope["method"] == "OPTIONS" and origin and _REQUEST_METHOD in headers:
            await self._preflight(headers)(scope, receive, send)
            return
        allowed = origin == self.origin

        async def send_with_cors(message: Message) -> None:
            """Let the app's origin read the answer, whatever its status."""
            if message["type"] == "http.response.start":
                response_headers = MutableHeaders(scope=message)
                response_headers.add_vary_header("Origin")
                if allowed:
                    response_headers["Access-Control-Allow-Origin"] = self.origin
                    response_headers["Access-Control-Expose-Headers"] = ", ".join(
                        EXPOSED_RESPONSE_HEADERS
                    )
            await send(message)

        await self.app(scope, receive, send_with_cors)
