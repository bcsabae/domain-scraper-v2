from __future__ import annotations

import base64
import contextlib
import selectors
import socket
import socketserver
import threading
from dataclasses import dataclass
from types import TracebackType
from urllib.parse import unquote, urlsplit

from .network import BlockedAddressError, NetworkPolicy, checked_address, open_checked_connection, url_host_port

_MAX_HEAD_BYTES = 65536
_CHUNK_BYTES = 65536
_HOP_BY_HOP = frozenset({"connection", "keep-alive", "proxy-connection", "proxy-authorization"})
GUARD_HEADER = "x-guard-proxy"
UNREACHABLE = "unreachable"


def _refusal(status: str, reason: str) -> bytes:
    lines = [f"HTTP/1.1 {status}", f"{GUARD_HEADER}: {reason}", "Content-Length: 0", "Connection: close"]
    return ("\r\n".join(lines) + "\r\n\r\n").encode("latin-1")


_BLOCKED_RESPONSE = _refusal("403 Forbidden", "blocked")
_BAD_GATEWAY_RESPONSE = _refusal("502 Bad Gateway", UNREACHABLE)
_TUNNEL_ESTABLISHED = b"HTTP/1.1 200 Connection established\r\n\r\n"


class ProxyProtocolError(Exception):
    pass


@dataclass(frozen=True)
class Upstream:
    host: str
    port: int
    authorization: str | None

    @classmethod
    def parse(cls, proxy_url: str) -> Upstream:
        parts = urlsplit(proxy_url)
        if parts.scheme != "http" or not parts.hostname:
            raise ProxyProtocolError("upstream proxy must be an http:// URL")
        authorization = None
        if parts.username is not None:
            credentials = f"{unquote(parts.username)}:{unquote(parts.password or '')}".encode()
            authorization = "Basic " + base64.b64encode(credentials).decode("ascii")
        return cls(host=parts.hostname, port=parts.port or 80, authorization=authorization)

    def header_lines(self) -> list[str]:
        return [f"Proxy-Authorization: {self.authorization}"] if self.authorization else []


@dataclass(frozen=True)
class RequestHead:
    method: str
    target: str
    version: str
    headers: list[tuple[str, str]]

    @classmethod
    def parse(cls, raw: bytes) -> RequestHead:
        lines = raw.decode("latin-1").split("\r\n")
        parts = lines[0].split(" ")
        if len(parts) != 3:
            raise ProxyProtocolError("malformed request line")
        headers = [tuple(part.strip() for part in line.split(":", 1)) for line in lines[1:] if ":" in line]
        return cls(method=parts[0], target=parts[1], version=parts[2], headers=headers)

    def destination(self) -> tuple[str, int]:
        if self.method == "CONNECT":
            host, _, port = self.target.rpartition(":")
            if not host or not port.isdigit():
                raise ProxyProtocolError("malformed CONNECT target")
            return host.strip("[]"), int(port)
        parts = urlsplit(self.target)
        if parts.scheme != "http" or not parts.hostname:
            raise ProxyProtocolError("only absolute http:// targets are proxied")
        return parts.hostname, parts.port or 80

    def forwarded(self, target: str, extra_headers: list[str]) -> bytes:
        kept = [f"{name}: {value}" for name, value in self.headers if name.lower() not in _HOP_BY_HOP]
        lines = [f"{self.method} {target} {self.version}", *kept, *extra_headers, "Connection: close"]
        return ("\r\n".join(lines) + "\r\n\r\n").encode("latin-1")

    def origin_form(self) -> str:
        parts = urlsplit(self.target)
        return (parts.path or "/") + (f"?{parts.query}" if parts.query else "")


def _read_head(sock: socket.socket) -> tuple[bytes, bytes]:
    buffer = b""
    while b"\r\n\r\n" not in buffer:
        chunk = sock.recv(_CHUNK_BYTES)
        if not chunk:
            raise ProxyProtocolError("connection closed before the request head")
        buffer += chunk
        if len(buffer) > _MAX_HEAD_BYTES:
            raise ProxyProtocolError("request head too large")
    head, _, rest = buffer.partition(b"\r\n\r\n")
    return head, rest


def _status_code(head: bytes) -> int:
    parts = head.split(b" ", 2)
    return int(parts[1]) if len(parts) > 1 and parts[1].isdigit() else 0


def _refuse(client: socket.socket, response: bytes) -> None:
    with contextlib.suppress(OSError):
        client.sendall(response)
    client.close()


def _send_or_close(remote: socket.socket, data: bytes) -> None:
    try:
        remote.sendall(data)
    except OSError:
        remote.close()
        raise


def _pump(first: socket.socket, second: socket.socket, idle_seconds: float) -> None:
    peers = {first: second, second: first}
    with selectors.DefaultSelector() as selector:
        for sock in peers:
            selector.register(sock, selectors.EVENT_READ)
        while True:
            ready = selector.select(idle_seconds)
            if not ready:
                return
            for key, _ in ready:
                data = key.fileobj.recv(_CHUNK_BYTES)
                if not data:
                    return
                peers[key.fileobj].sendall(data)


class GuardProxy:
    def __init__(self, policy: NetworkPolicy, upstream_url: str | None, timeout_seconds: float) -> None:
        self._policy = policy
        self._upstream = Upstream.parse(upstream_url) if upstream_url else None
        self._timeout = timeout_seconds
        self._lock = threading.Lock()
        self._blocked: dict[tuple[str, int], str] = {}
        self._server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), self._handler_class(), bind_and_activate=True)
        self._server.daemon_threads = True

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self._server.server_address[1]}"

    def __enter__(self) -> GuardProxy:
        threading.Thread(target=self._server.serve_forever, name="guard-proxy", daemon=True).start()
        return self

    def __exit__(
        self, exc_type: type[BaseException] | None, exc: BaseException | None, traceback: TracebackType | None
    ) -> None:
        self._server.shutdown()
        self._server.server_close()

    def blocked_verdict(self, host: str, port: int) -> str | None:
        with self._lock:
            return self._blocked.get((host.lower(), port))

    def verdict_for(self, url: str) -> str | None:
        try:
            host, port = url_host_port(url)
        except BlockedAddressError:
            return None
        return self.blocked_verdict(host, port)

    def _record_block(self, host: str, port: int, verdict: str) -> None:
        with self._lock:
            self._blocked[(host.lower(), port)] = verdict

    def _handler_class(self) -> type[socketserver.BaseRequestHandler]:
        proxy = self

        class Handler(socketserver.BaseRequestHandler):
            def handle(self) -> None:
                proxy._serve(self.request)

        return Handler

    def _serve(self, client: socket.socket) -> None:
        client.settimeout(self._timeout)
        try:
            raw_head, rest = _read_head(client)
            head = RequestHead.parse(raw_head)
            host, port = head.destination()
        except (ProxyProtocolError, OSError):
            client.close()
            return
        try:
            remote = self._open(head, host, port)
        except BlockedAddressError as exc:
            self._record_block(host, port, str(exc))
            _refuse(client, _BLOCKED_RESPONSE)
            return
        except (ProxyProtocolError, OSError):
            _refuse(client, _BAD_GATEWAY_RESPONSE)
            return
        try:
            if head.method == "CONNECT":
                client.sendall(_TUNNEL_ESTABLISHED)
            if rest:
                remote.sendall(rest)
            _pump(client, remote, self._timeout)
        except OSError:
            return
        finally:
            remote.close()
            client.close()

    def _open(self, head: RequestHead, host: str, port: int) -> socket.socket:
        if self._upstream is None:
            remote = open_checked_connection(host, port, self._policy, self._timeout)
            if head.method != "CONNECT":
                _send_or_close(remote, head.forwarded(head.origin_form(), []))
            return remote
        checked_address(host, port, self._policy)
        return self._open_via_upstream(head, self._upstream)

    def _open_via_upstream(self, head: RequestHead, upstream: Upstream) -> socket.socket:
        remote = open_checked_connection(upstream.host, upstream.port, self._policy, self._timeout)
        if head.method != "CONNECT":
            _send_or_close(remote, head.forwarded(head.target, upstream.header_lines()))
            return remote
        connect = [f"CONNECT {head.target} HTTP/1.1", f"Host: {head.target}", *upstream.header_lines()]
        _send_or_close(remote, ("\r\n".join(connect) + "\r\n\r\n").encode("latin-1"))
        try:
            response, _ = _read_head(remote)
        except (ProxyProtocolError, OSError):
            remote.close()
            raise
        if _status_code(response) != 200:
            remote.close()
            raise ProxyProtocolError("upstream proxy refused the tunnel")
        return remote
