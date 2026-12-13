"""Serve issuers' key sets from a loopback HTTP server.

Tests of an application built from settings need real JWKS endpoints: which
issuer a token goes to is decided by asking each issuer's key set for the
token's key ID (ADR-0018). Nothing leaves the machine.
"""

import json
import threading
from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

JWKS_PATH = "/.well-known/jwks.json"


class _Handler(BaseHTTPRequestHandler):
    """Answer with the key set published at the requested path, or 404."""

    def do_GET(self) -> None:
        """Serve the key set for this path."""
        body: bytes | None = getattr(self.server, "documents", {}).get(self.path)
        self.send_response(404 if body is None else 200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body or b"")))
        self.end_headers()
        self.wfile.write(body or b"")

    def log_message(self, format: str, *args: Any) -> None:
        """Keep the test output quiet."""


@contextmanager
def serving(key_sets: Mapping[str, list[dict[str, Any]]]) -> Iterator[str]:
    """Publish key sets under issuer paths on a loopback server.

    Args:
        key_sets: For each issuer path (such as ``/auth/v1``), the keys its
            ``/.well-known/jwks.json`` publishes.

    Yields:
        The server's origin, ``http://127.0.0.1:<port>``.
    """
    server: Any = ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
    server.documents = {
        path + JWKS_PATH: json.dumps({"keys": keys}).encode()
        for path, keys in key_sets.items()
    }
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}"
    finally:
        server.shutdown()
        server.server_close()
        thread.join()
