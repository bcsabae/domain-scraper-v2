from __future__ import annotations

import json
import os
import sys
import threading
import urllib.request
from collections.abc import Callable, Mapping, Sequence
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

from .environment import SettingsError
from .settings import load_health_settings

HEALTH_PATH = "/health"
SERVE_POLL_SECONDS = 0.05
PROBE_FLAG = "--probe"
PROBE_TIMEOUT_SECONDS = 4
EXIT_HEALTHY = 0
EXIT_UNHEALTHY = 1
EXIT_USAGE = 2

HealthReport = Callable[[], tuple[bool, dict[str, Any]]]


def _handler(report: HealthReport) -> type[BaseHTTPRequestHandler]:
    class HealthHandler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            if self.path.split("?")[0] != HEALTH_PATH:
                self._send(HTTPStatus.NOT_FOUND, {"status": "not_found"})
                return
            healthy, body = report()
            self._send(HTTPStatus.OK if healthy else HTTPStatus.SERVICE_UNAVAILABLE, body)

        def _send(self, status: int, body: dict[str, Any]) -> None:
            data = json.dumps(body).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, format: str, *args: object) -> None:
            return

    return HealthHandler


class HealthServer:
    def __init__(self, host: str, port: int, report: HealthReport) -> None:
        self._server = ThreadingHTTPServer((host, port), _handler(report))
        self._server.daemon_threads = True
        self._thread = threading.Thread(target=self._serve, name="health", daemon=True)

    @property
    def port(self) -> int:
        return self._server.server_address[1]

    def _serve(self) -> None:
        self._server.serve_forever(poll_interval=SERVE_POLL_SECONDS)

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._server.shutdown()
        self._server.server_close()


def probe(environ: Mapping[str, str]) -> int:
    try:
        settings = load_health_settings(environ)
    except SettingsError:
        return EXIT_UNHEALTHY
    url = f"http://{settings.health_host}:{settings.health_port}{HEALTH_PATH}"
    try:
        with urllib.request.urlopen(url, timeout=PROBE_TIMEOUT_SECONDS) as response:
            return EXIT_HEALTHY if response.status == HTTPStatus.OK else EXIT_UNHEALTHY
    except OSError:
        return EXIT_UNHEALTHY


def main(arguments: Sequence[str], environ: Mapping[str, str]) -> int:
    if list(arguments) != [PROBE_FLAG]:
        print(f"usage: python -m outreach_worker.health {PROBE_FLAG}", file=sys.stderr)
        return EXIT_USAGE
    return probe(environ)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:], os.environ))
