import re
import socket

import httpx
import pytest
import respx

from intel_framework import BlockedAddressError, ConfigError, NetworkPolicy
from intel_framework.fetching import FetchError, fetch_httpx
from intel_framework.guard_proxy import GuardProxy, ProxyProtocolError
from intel_framework.network import UrlGuard, is_public_address
from tests.support import ALLOW_LOCAL, PUBLIC_IP, Route, fixed, pack_config, port_of, rebinding

CRAWL = pack_config().crawl


@pytest.mark.parametrize(
    "address",
    [
        "127.0.0.1",
        "10.1.2.3",
        "172.16.0.1",
        "192.168.1.10",
        "169.254.169.254",
        "100.64.0.1",
        "0.0.0.0",
        "224.0.0.1",
        "240.0.0.1",
        "::1",
        "fe80::1",
        "fc00::1",
        "::ffff:127.0.0.1",
        "ff02::1",
    ],
)
def test_non_public_addresses(address):
    assert is_public_address(address) is False


@pytest.mark.parametrize("address", [PUBLIC_IP, "1.1.1.1", "2606:4700:4700::1111"])
def test_public_addresses(address):
    assert is_public_address(address) is True


def test_default_policy_blocks_loopback_literal():
    assert UrlGuard(NetworkPolicy()).verdict("http://127.0.0.1:8080/") == "blocked_address: 127.0.0.1"


def test_default_policy_blocks_name_resolving_to_private_address(fake_dns):
    fake_dns({"intranet.example": fixed("192.168.1.10")})
    with pytest.raises(BlockedAddressError, match=re.escape("blocked_address: intranet.example")):
        UrlGuard(NetworkPolicy()).check("https://intranet.example/admin")


def test_any_private_answer_blocks_the_host(fake_dns):
    fake_dns({"mixed.example": fixed(PUBLIC_IP, "10.0.0.1")})
    assert UrlGuard(NetworkPolicy()).verdict("https://mixed.example/") == "blocked_address: mixed.example"


def test_public_host_is_allowed(fake_dns):
    fake_dns({"shop.example": fixed(PUBLIC_IP)})
    assert UrlGuard(NetworkPolicy()).verdict("https://shop.example/") is None


def test_unresolvable_host_is_refused(fake_dns):
    fake_dns({})
    assert UrlGuard(NetworkPolicy()).verdict("https://nowhere.example/") == "unresolvable_host: nowhere.example"


@pytest.mark.parametrize("url", ["file:///etc/passwd", "ftp://shop.example/", "javascript:alert(1)"])
def test_only_http_and_https_are_allowed(url):
    assert UrlGuard(ALLOW_LOCAL).verdict(url).startswith("blocked_scheme")


def test_allow_private_policy_permits_local_addresses():
    assert UrlGuard(ALLOW_LOCAL).verdict("http://127.0.0.1:8080/") is None


def test_allow_private_cannot_come_from_profile_config():
    with pytest.raises(ConfigError):
        pack_config({"crawl": {"allow_private": True}})
    with pytest.raises(ConfigError):
        pack_config({"network": {"allow_private": True}})


def test_httpx_fetch_blocks_local_site_by_default(shop_site):
    with pytest.raises(FetchError, match=re.escape("blocked_address: 127.0.0.1")):
        fetch_httpx(shop_site + "/", CRAWL, NetworkPolicy())


def test_httpx_connects_to_the_checked_address(serve_site, fake_dns, public_ip_connections):
    site = serve_site({"/": Route(body="<p>public</p>")})
    fake_dns({"shop.example": fixed(PUBLIC_IP)})
    fetched = fetch_httpx(f"http://shop.example:{port_of(site)}/", CRAWL, NetworkPolicy())
    assert fetched.html == "<p>public</p>"
    assert public_ip_connections == [(PUBLIC_IP, port_of(site))]


def test_httpx_dns_rebinding_cannot_reach_loopback(serve_site, fake_dns, public_ip_connections):
    site = serve_site({"/": Route(body="<p>internal</p>")})
    fake_dns({"rebind.example": rebinding(PUBLIC_IP, "127.0.0.1")})
    with pytest.raises(FetchError, match=re.escape("blocked_address: rebind.example")):
        fetch_httpx(f"http://rebind.example:{port_of(site)}/", CRAWL, NetworkPolicy())
    assert public_ip_connections == []


@respx.mock
def test_httpx_fetch_checks_every_redirect_hop(fake_dns):
    fake_dns({"shop.example": fixed(PUBLIC_IP), "metadata.internal": fixed("169.254.169.254")})
    respx.get("https://shop.example/").mock(
        return_value=httpx.Response(302, headers={"Location": "http://metadata.internal/latest/"})
    )
    internal = respx.get("http://metadata.internal/latest/").mock(return_value=httpx.Response(200, text="secret"))
    with pytest.raises(FetchError, match=re.escape("blocked_address: metadata.internal")):
        fetch_httpx("https://shop.example/", CRAWL, NetworkPolicy())
    assert not internal.called


@respx.mock
def test_httpx_fetch_follows_public_redirects(fake_dns):
    fake_dns({"shop.example": fixed(PUBLIC_IP), "www.shop.example": fixed(PUBLIC_IP)})
    respx.get("https://shop.example/").mock(
        return_value=httpx.Response(301, headers={"Location": "https://www.shop.example/"})
    )
    respx.get("https://www.shop.example/").mock(return_value=httpx.Response(200, text="<p>ok</p>"))
    fetched = fetch_httpx("https://shop.example/", CRAWL, NetworkPolicy())
    assert fetched.final_url == "https://www.shop.example/"
    assert fetched.html == "<p>ok</p>"


def test_httpx_chains_through_an_upstream_proxy(serve_site):
    site = serve_site({"/": Route(body="<p>via proxy</p>")})
    with GuardProxy(ALLOW_LOCAL, None, 5) as upstream:
        crawl = pack_config({"crawl": {"proxy_url": upstream.url}}).crawl
        assert fetch_httpx(site + "/", crawl, ALLOW_LOCAL).html == "<p>via proxy</p>"


def tunnel_request(proxy_url: str, target: str) -> bytes:
    with socket.create_connection(("127.0.0.1", port_of(proxy_url)), 5) as client:
        client.sendall(f"CONNECT {target} HTTP/1.1\r\nHost: {target}\r\n\r\n".encode())
        established = client.recv(4096)
        if b" 200 " not in established:
            return established
        client.sendall(f"GET / HTTP/1.1\r\nHost: {target}\r\nConnection: close\r\n\r\n".encode())
        chunks = []
        while chunk := client.recv(4096):
            chunks.append(chunk)
        return b"".join(chunks)


def test_proxy_tunnels_connect_to_allowed_destinations(serve_site):
    site = serve_site({"/": Route(body="<p>tunnelled</p>")})
    with GuardProxy(ALLOW_LOCAL, None, 5) as proxy:
        assert b"<p>tunnelled</p>" in tunnel_request(proxy.url, f"127.0.0.1:{port_of(site)}")


def test_proxy_refuses_connect_to_blocked_destinations_and_records_why(serve_site):
    site = serve_site({"/": Route(body="<p>secret</p>")})
    with GuardProxy(NetworkPolicy(), None, 5) as proxy:
        response = tunnel_request(proxy.url, f"127.0.0.1:{port_of(site)}")
        assert response.startswith(b"HTTP/1.1 403")
        assert proxy.blocked_verdict("127.0.0.1", port_of(site)) == "blocked_address: 127.0.0.1"
        assert proxy.verdict_for(f"https://127.0.0.1:{port_of(site)}/") == "blocked_address: 127.0.0.1"


def test_upstream_proxy_must_be_http():
    with pytest.raises(ProxyProtocolError, match="http:// URL"):
        GuardProxy(ALLOW_LOCAL, "socks5://proxy.example:1080", 5)
