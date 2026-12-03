from __future__ import annotations

import json
import ssl
import subprocess
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from outreach_worker.handlers import JobControl
from tests.worker_fakes import FakeApi

HOOK_HOST = "hooks.example.com"


def handler_control(api: FakeApi, work_dir: Path) -> JobControl:
    work_dir.mkdir(parents=True, exist_ok=True)
    return JobControl(api, "holder:1", work_dir)


@dataclass(frozen=True)
class Certificate:
    cert: Path
    key: Path

    def server_context(self) -> ssl.SSLContext:
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(self.cert, self.key)
        return context

    def client_context(self) -> ssl.SSLContext:
        return ssl.create_default_context(cafile=str(self.cert))


def self_signed_certificate(folder: Path, host: str) -> Certificate:
    certificate = Certificate(folder / "cert.pem", folder / "key.pem")
    subprocess.run(
        [
            "openssl",
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-days",
            "1",
            "-keyout",
            str(certificate.key),
            "-out",
            str(certificate.cert),
            "-subj",
            f"/CN={host}",
            "-addext",
            f"subjectAltName=DNS:{host}",
        ],
        check=True,
        capture_output=True,
    )
    return certificate


@dataclass(frozen=True)
class HookResponse:
    status: int = 200
    delay_seconds: float = 0
    location: str | None = None


@dataclass(frozen=True)
class ReceivedHook:
    path: str
    headers: dict[str, str]
    body: bytes

    def json(self) -> Any:
        return json.loads(self.body)


def _hook_handler(responses: dict[str, HookResponse], received: list[ReceivedHook]) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            self.do_POST()

        def do_POST(self) -> None:
            length = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(length)
            received.append(ReceivedHook(self.path, {k.lower(): v for k, v in self.headers.items()}, body))
            response = responses.get(self.path, HookResponse())
            if response.delay_seconds:
                threading.Event().wait(response.delay_seconds)
            self.send_response(response.status)
            if response.location:
                self.send_header("Location", response.location)
            self.send_header("Content-Length", "2")
            self.end_headers()
            self.wfile.write(b"ok")

        def log_message(self, format: str, *args: object) -> None:
            return

    return Handler


@contextmanager
def running_hook_server(
    certificate: Certificate, responses: dict[str, HookResponse], received: list[ReceivedHook]
) -> Iterator[int]:
    server = ThreadingHTTPServer(("127.0.0.1", 0), _hook_handler(responses, received))
    server.daemon_threads = True
    server.socket = certificate.server_context().wrap_socket(server.socket, server_side=True)
    threading.Thread(target=server.serve_forever, args=(0.05,), daemon=True).start()
    try:
        yield server.server_address[1]
    finally:
        server.shutdown()
        server.server_close()
