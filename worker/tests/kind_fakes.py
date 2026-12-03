from __future__ import annotations

import json
import ssl
import subprocess
import threading
from collections.abc import Callable, Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from outreach_worker.errors import Forbidden, NotFound
from outreach_worker.handlers import JobControl
from outreach_worker.redaction import Redactor

HOOK_HOST = "hooks.example.com"


@dataclass
class HandlerApi:
    secrets: dict[str, str] = field(default_factory=dict)
    objects: dict[str, bytes] = field(default_factory=dict)
    rpc_results: dict[str, Any] = field(default_factory=dict)
    calls: list[tuple] = field(default_factory=list)
    uploaded: dict[str, tuple[bytes, str]] = field(default_factory=dict)
    on_upload: Callable[[], None] | None = None
    redactor: Redactor = field(default_factory=Redactor)
    masked: list[str] = field(default_factory=list)

    def named(self, name: str) -> list[tuple]:
        return [call for call in self.calls if call[0] == name]

    def redact(self, text: str) -> str:
        return self.redactor.redact(text)

    def mask(self, *values: str | None) -> None:
        self.masked.extend(value for value in values if value)
        self.redactor.add(*values)

    def rpc(self, name: str, args: dict[str, Any]) -> Any:
        self.calls.append(("rpc", name, args))
        result = self.rpc_results.get(name)
        if isinstance(result, Exception):
            raise result
        return result

    def upload(self, bucket: str, object_name: str, local_path: Path, content_type: str) -> None:
        self.calls.append(("upload", bucket, object_name, content_type))
        self.uploaded[object_name] = (local_path.read_bytes(), content_type)
        if self.on_upload is not None:
            self.on_upload()

    def download(self, bucket: str, object_name: str) -> bytes:
        self.calls.append(("download", bucket, object_name))
        if object_name not in self.objects:
            raise NotFound("object_not_found")
        return self.objects[object_name]

    def delete(self, bucket: str, object_names: Sequence[str]) -> list[str]:
        self.calls.append(("delete", bucket, list(object_names)))
        deleted = [name for name in object_names if name in self.objects]
        for name in deleted:
            del self.objects[name]
        return deleted

    def read_secret(self, ref: str) -> str:
        self.calls.append(("read_secret", ref))
        if ref not in self.secrets:
            raise Forbidden("secret_not_available")
        self.redactor.add(self.secrets[ref])
        return self.secrets[ref]


def handler_control(api: HandlerApi, work_dir: Path) -> JobControl:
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
