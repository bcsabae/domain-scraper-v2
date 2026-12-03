from __future__ import annotations

import contextlib
import selectors
import socket
import socketserver
import threading
from types import TracebackType

from .network import BlockedAddressError, NetworkPolicy, checked_addresses, open_checked_connection, url_host_port
from .proxy_wire import (
    BAD_GATEWAY_RESPONSE,
    BLOCKED,
    BLOCKED_RESPONSE,
    CHUNK_BYTES,
    TUNNEL_ESTABLISHED,
    UNREACHABLE,
    ProxyProtocolError,
    RequestHead,
    Upstream,
    read_head,
    status_code,
)

SERVE_POLL_SECONDS = 0.05


class DestinationRefused(Exception):
    pass


def _refuse(client: socket.socket, response: bytes) -> None:
    with contextlib.suppress(OSError):
        client.sendall(response)
    client.close()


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
                data = key.fileobj.recv(CHUNK_BYTES)
                if not data:
                    return
                peers[key.fileobj].sendall(data)


class _UpstreamBlocked(Exception):
    pass


class GuardProxy:
    def __init__(self, policy: NetworkPolicy, upstream_url: str | None, timeout_seconds: float) -> None:
        self._policy = policy
        self._upstream = Upstream.parse(upstream_url) if upstream_url else None
        self._timeout = timeout_seconds
        self._lock = threading.Lock()
        self._blocked: dict[tuple[str, int], str] = {}
        self._server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), self._handler_class())
        self._server.daemon_threads = True

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self._server.server_address[1]}"

    def __enter__(self) -> GuardProxy:
        threading.Thread(
            target=self._server.serve_forever, args=(SERVE_POLL_SECONDS,), name="guard-proxy", daemon=True
        ).start()
        return self

    def __exit__(
        self, exc_type: type[BaseException] | None, exc: BaseException | None, traceback: TracebackType | None
    ) -> None:
        self._server.shutdown()
        self._server.server_close()

    def verdict_for(self, url: str) -> str | None:
        try:
            host, port = url_host_port(url)
        except BlockedAddressError:
            return None
        return self._blocked_verdict(host, port)

    def refusal(self, url: str, guard_reason: str | None) -> str | None:
        if guard_reason == BLOCKED:
            return self.verdict_for(url) or self._upstream_verdict() or f"blocked_address: {url}"
        if guard_reason == UNREACHABLE:
            return f"unreachable: {url}"
        return None

    def _upstream_verdict(self) -> str | None:
        if self._upstream is None:
            return None
        verdict = self._blocked_verdict(self._upstream.host, self._upstream.port)
        return f"blocked_upstream_proxy: {verdict}" if verdict else None

    def _blocked_verdict(self, host: str, port: int) -> str | None:
        with self._lock:
            return self._blocked.get((host.lower(), port))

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
            raw_head, rest = read_head(client)
            head = RequestHead.parse(raw_head)
            host, port = head.destination()
        except (ProxyProtocolError, OSError):
            client.close()
            return
        try:
            remote, early_bytes = self._open(head, host, port)
        except _UpstreamBlocked:
            _refuse(client, BLOCKED_RESPONSE)
            return
        except BlockedAddressError as exc:
            self._record_block(host, port, str(exc))
            _refuse(client, BLOCKED_RESPONSE)
            return
        except (ProxyProtocolError, OSError):
            _refuse(client, BAD_GATEWAY_RESPONSE)
            return
        with remote, client:
            try:
                if head.method == "CONNECT":
                    client.sendall(TUNNEL_ESTABLISHED + early_bytes)
                if rest:
                    remote.sendall(rest)
                _pump(client, remote, self._timeout)
            except OSError:
                return

    def _open(self, head: RequestHead, host: str, port: int) -> tuple[socket.socket, bytes]:
        self._policy.require_port(port)
        if self._upstream is not None:
            checked_addresses(host, port, self._policy)
            return self._open_via_upstream(head, self._upstream)
        with contextlib.ExitStack() as stack:
            remote = stack.enter_context(open_checked_connection(host, port, self._policy, self._timeout))
            if head.method != "CONNECT":
                remote.sendall(head.forwarded(head.origin_form(), []))
            stack.pop_all()
            return remote, b""

    def _connect_upstream(self, upstream: Upstream) -> socket.socket:
        try:
            return open_checked_connection(upstream.host, upstream.port, self._policy, self._timeout)
        except BlockedAddressError as exc:
            self._record_block(upstream.host, upstream.port, str(exc))
            raise _UpstreamBlocked from exc

    def _open_via_upstream(self, head: RequestHead, upstream: Upstream) -> tuple[socket.socket, bytes]:
        with contextlib.ExitStack() as stack:
            remote = stack.enter_context(self._connect_upstream(upstream))
            if head.method != "CONNECT":
                remote.sendall(head.forwarded(head.target, upstream.header_lines()))
                stack.pop_all()
                return remote, b""
            remote.sendall(upstream.connect_head(head.target))
            response, early_bytes = read_head(remote)
            if status_code(response) != 200:
                raise ProxyProtocolError("upstream proxy refused the tunnel")
            stack.pop_all()
            return remote, early_bytes
