from __future__ import annotations

import base64
import socket
from dataclasses import dataclass
from urllib.parse import unquote, urlsplit

MAX_HEAD_BYTES = 65536
CHUNK_BYTES = 65536
GUARD_HEADER = "x-guard-proxy"
BLOCKED = "blocked"
UNREACHABLE = "unreachable"
_HOP_BY_HOP = frozenset({"connection", "keep-alive", "proxy-connection", "proxy-authorization"})


class ProxyProtocolError(Exception):
    pass


def encode_head(lines: list[str]) -> bytes:
    return ("\r\n".join(lines) + "\r\n\r\n").encode("latin-1")


def refusal(status: str, reason: str) -> bytes:
    return encode_head([f"HTTP/1.1 {status}", f"{GUARD_HEADER}: {reason}", "Content-Length: 0", "Connection: close"])


BLOCKED_RESPONSE = refusal("403 Forbidden", BLOCKED)
BAD_GATEWAY_RESPONSE = refusal("502 Bad Gateway", UNREACHABLE)
TUNNEL_ESTABLISHED = encode_head(["HTTP/1.1 200 Connection established"])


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

    def connect_head(self, target: str) -> bytes:
        return encode_head([f"CONNECT {target} HTTP/1.1", f"Host: {target}", *self.header_lines()])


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
        if len(parts) != 3 or not all(parts):
            raise ProxyProtocolError("malformed request line")
        headers = [_header(line) for line in lines[1:] if ":" in line]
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
        return encode_head([f"{self.method} {target} {self.version}", *kept, *extra_headers, "Connection: close"])

    def origin_form(self) -> str:
        parts = urlsplit(self.target)
        return (parts.path or "/") + (f"?{parts.query}" if parts.query else "")


def _header(line: str) -> tuple[str, str]:
    name, _, value = line.partition(":")
    return name.strip(), value.strip()


def read_head(sock: socket.socket) -> tuple[bytes, bytes]:
    buffer = b""
    while b"\r\n\r\n" not in buffer:
        if len(buffer) > MAX_HEAD_BYTES:
            raise ProxyProtocolError("head too large")
        chunk = sock.recv(CHUNK_BYTES)
        if not chunk:
            raise ProxyProtocolError("connection closed before the head")
        buffer += chunk
    head, _, rest = buffer.partition(b"\r\n\r\n")
    if len(head) > MAX_HEAD_BYTES:
        raise ProxyProtocolError("head too large")
    return head, rest


def status_code(head: bytes) -> int:
    parts = head.split(b" ", 2)
    return int(parts[1]) if len(parts) > 1 and parts[1].isdigit() else 0
