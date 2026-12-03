import base64
import socket
import threading

import pytest

from intel_framework import NetworkPolicy
from intel_framework.guard_proxy import GuardProxy
from intel_framework.proxy_wire import (
    MAX_HEAD_BYTES,
    ProxyProtocolError,
    RequestHead,
    Upstream,
    encode_head,
    read_head,
    status_code,
)
from tests.support import ALLOW_LOCAL, port_of


def test_upstream_parse_builds_basic_proxy_authorization():
    upstream = Upstream.parse("http://us%40er:p%3Ass@proxy.example:3128")
    expected = "Basic " + base64.b64encode(b"us@er:p:ss").decode()
    assert (upstream.host, upstream.port, upstream.authorization) == ("proxy.example", 3128, expected)
    assert upstream.header_lines() == [f"Proxy-Authorization: {expected}"]
    assert upstream.connect_head("shop.example:443") == encode_head(
        ["CONNECT shop.example:443 HTTP/1.1", "Host: shop.example:443", f"Proxy-Authorization: {expected}"]
    )


def test_upstream_without_credentials_sends_no_authorization():
    upstream = Upstream.parse("http://proxy.example")
    assert (upstream.port, upstream.header_lines()) == (80, [])


@pytest.mark.parametrize("url", ["https://proxy.example", "socks5://proxy.example:1080", "http://", "proxy.example"])
def test_upstream_must_be_http(url):
    with pytest.raises(ProxyProtocolError, match="http:// URL"):
        Upstream.parse(url)


def test_forwarding_strips_hop_by_hop_headers_and_closes():
    head = RequestHead.parse(
        b"GET http://shop.example/a?b=1 HTTP/1.1\r\nHost: shop.example\r\nProxy-Connection: keep-alive\r\n"
        b"Proxy-Authorization: Basic eA==\r\nConnection: keep-alive\r\nKeep-Alive: 5\r\nAccept: text/html"
    )
    assert head.destination() == ("shop.example", 80)
    assert head.origin_form() == "/a?b=1"
    assert head.forwarded(head.origin_form(), ["X-Extra: 1"]) == encode_head(
        ["GET /a?b=1 HTTP/1.1", "Host: shop.example", "Accept: text/html", "X-Extra: 1", "Connection: close"]
    )


def test_connect_destination_supports_ipv6_literals():
    assert RequestHead.parse(b"CONNECT [::1]:8443 HTTP/1.1").destination() == ("::1", 8443)


@pytest.mark.parametrize("raw", [b"GET /only-two", b"GET  HTTP/1.1", b""])
def test_malformed_request_line_is_rejected(raw):
    with pytest.raises(ProxyProtocolError, match="malformed request line"):
        RequestHead.parse(raw)


@pytest.mark.parametrize("target", ["shop.example", "shop.example:https", ":443"])
def test_malformed_connect_target_is_rejected(target):
    with pytest.raises(ProxyProtocolError, match="malformed CONNECT target"):
        RequestHead.parse(f"CONNECT {target} HTTP/1.1".encode()).destination()


def test_only_absolute_http_targets_are_proxied():
    with pytest.raises(ProxyProtocolError, match="absolute http://"):
        RequestHead.parse(b"GET /relative HTTP/1.1").destination()


def test_head_over_the_maximum_size_is_rejected():
    reader, writer = socket.socketpair()
    oversized = b"GET / HTTP/1.1\r\nX: " + b"a" * (MAX_HEAD_BYTES + 10)
    with reader, writer:
        threading.Thread(target=writer.sendall, args=(oversized,), daemon=True).start()
        with pytest.raises(ProxyProtocolError, match="head too large"):
            read_head(reader)


def test_read_head_returns_the_bytes_after_it():
    reader, writer = socket.socketpair()
    with reader, writer:
        writer.sendall(b"HTTP/1.1 200 OK\r\n\r\nearly")
        head, rest = read_head(reader)
    assert (status_code(head), rest) == (200, b"early")


def fake_upstream(reply: bytes, received: list[bytes]) -> socket.socket:
    listener = socket.socket()
    listener.bind(("127.0.0.1", 0))
    listener.listen()

    def serve() -> None:
        try:
            connection, _ = listener.accept()
        except OSError:
            return
        with connection:
            head, _ = read_head(connection)
            received.append(head)
            connection.sendall(reply)

    threading.Thread(target=serve, daemon=True).start()
    return listener


def proxy_exchange(proxy_url: str, request: bytes) -> bytes:
    with socket.create_connection(("127.0.0.1", port_of(proxy_url)), 5) as client:
        client.sendall(request)
        chunks = []
        while chunk := client.recv(4096):
            chunks.append(chunk)
        return b"".join(chunks)


def test_upstream_refusing_connect_gives_bad_gateway():
    received: list[bytes] = []
    with fake_upstream(b"HTTP/1.1 407 Proxy Authentication Required\r\n\r\n", received) as listener:
        upstream_url = f"http://user:pw@127.0.0.1:{listener.getsockname()[1]}"
        with GuardProxy(ALLOW_LOCAL, upstream_url, 5) as proxy:
            response = proxy_exchange(proxy.url, b"CONNECT 127.0.0.1:443 HTTP/1.1\r\nHost: 127.0.0.1:443\r\n\r\n")
    assert response.startswith(b"HTTP/1.1 502")
    assert b"x-guard-proxy: unreachable" in response
    assert received[0].startswith(b"CONNECT 127.0.0.1:443 HTTP/1.1")
    assert b"Proxy-Authorization: Basic dXNlcjpwdw==" in received[0]


def test_tunnel_forwards_bytes_the_upstream_sent_after_its_reply():
    received: list[bytes] = []
    listener = fake_upstream(b"HTTP/1.1 200 Connection established\r\n\r\nserver-hello", received)
    with listener, GuardProxy(ALLOW_LOCAL, f"http://127.0.0.1:{listener.getsockname()[1]}", 5) as proxy:
        response = proxy_exchange(proxy.url, b"CONNECT 127.0.0.1:443 HTTP/1.1\r\n\r\n")
    assert response == b"HTTP/1.1 200 Connection established\r\n\r\nserver-hello"


def test_plain_http_is_forwarded_in_absolute_form_via_upstream():
    received: list[bytes] = []
    with fake_upstream(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok", received) as listener:
        upstream_url = f"http://user:pw@127.0.0.1:{listener.getsockname()[1]}"
        with GuardProxy(ALLOW_LOCAL, upstream_url, 5) as proxy:
            response = proxy_exchange(
                proxy.url,
                b"GET http://127.0.0.1:8080/x HTTP/1.1\r\nHost: 127.0.0.1:8080\r\nProxy-Connection: x\r\n\r\n",
            )
    assert response.endswith(b"ok")
    assert (
        received[0]
        == encode_head(
            [
                "GET http://127.0.0.1:8080/x HTTP/1.1",
                "Host: 127.0.0.1:8080",
                "Proxy-Authorization: Basic dXNlcjpwdw==",
                "Connection: close",
            ]
        )[:-4]
    )


def test_blocked_destination_is_not_sent_to_the_upstream():
    received: list[bytes] = []
    with fake_upstream(b"HTTP/1.1 200 OK\r\n\r\n", received) as listener:
        upstream_url = f"http://127.0.0.1:{listener.getsockname()[1]}"
        with GuardProxy(NetworkPolicy(), upstream_url, 5) as proxy:
            response = proxy_exchange(proxy.url, b"GET http://10.0.0.1/ HTTP/1.1\r\nHost: 10.0.0.1\r\n\r\n")
    assert response.startswith(b"HTTP/1.1 403")
    assert received == []
