import re
import socket

import pytest

from crawl_engine import ConfigError, fetching
from crawl_engine.fetching import FetchError, fetch_httpx
from net_guard import BlockedAddressError, NetworkPolicy
from net_guard.guard_proxy import GuardProxy
from net_guard.network import (
    CRAWL_PORTS,
    WEBHOOK_POLICY,
    WEBHOOK_PORTS,
    checked_addresses,
    is_public_address,
    open_checked_connection,
    url_host_port,
)
from tests.support import (
    ALLOW_LOCAL,
    DEAD_PUBLIC_IP,
    PUBLIC_ANY_PORT,
    PUBLIC_IP,
    Route,
    fixed,
    pack_config,
    port_of,
    rebinding,
)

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
        "::",
        "fe80::1",
        "fc00::1",
        "fec0::1",
        "ff02::1",
        "::ffff:127.0.0.1",
        "::7f00:1",
        "::5db8:d70e",
        "64:ff9b::7f00:1",
        "64:ff9b::a9fe:a9fe",
        "64:ff9b:1::5db8:d70e",
        "2002:7f00:1::1",
        "2002:a00:1::1",
        "2001:0:4136:e378:8000:63bf:3fff:fdd2",
    ],
)
def test_non_public_addresses(address):
    assert is_public_address(address) is False


@pytest.mark.parametrize(
    "address",
    [PUBLIC_IP, "1.1.1.1", "2606:4700:4700::1111", "::ffff:5db8:d70e", "64:ff9b::5db8:d70e", "2002:5db8:d70e::1"],
)
def test_public_addresses(address):
    assert is_public_address(address) is True


def test_default_policy_blocks_loopback_literal():
    with pytest.raises(BlockedAddressError, match=re.escape("blocked_address: 127.0.0.1")):
        checked_addresses("127.0.0.1", 80, NetworkPolicy())


def test_default_policy_blocks_name_resolving_to_private_address(fake_dns):
    fake_dns({"intranet.example": fixed("192.168.1.10")})
    with pytest.raises(BlockedAddressError, match=re.escape("blocked_address: intranet.example")):
        checked_addresses("intranet.example", 443, NetworkPolicy())


def test_any_private_answer_blocks_the_host(fake_dns):
    fake_dns({"mixed.example": fixed(PUBLIC_IP, "10.0.0.1")})
    with pytest.raises(BlockedAddressError):
        checked_addresses("mixed.example", 443, NetworkPolicy())


def test_public_host_returns_every_checked_address(fake_dns):
    fake_dns({"shop.example": fixed(PUBLIC_IP, DEAD_PUBLIC_IP)})
    assert checked_addresses("shop.example", 443, NetworkPolicy()) == [PUBLIC_IP, DEAD_PUBLIC_IP]


def test_unresolvable_host_is_refused(fake_dns):
    fake_dns({})
    with pytest.raises(BlockedAddressError, match=re.escape("unresolvable_host: nowhere.example")):
        checked_addresses("nowhere.example", 443, NetworkPolicy())


@pytest.mark.parametrize("url", ["file:///etc/passwd", "ftp://shop.example/", "javascript:alert(1)"])
def test_only_http_and_https_urls_have_a_destination(url):
    with pytest.raises(BlockedAddressError, match="blocked_scheme"):
        url_host_port(url)


def test_allow_private_policy_permits_local_addresses():
    assert checked_addresses("127.0.0.1", 80, ALLOW_LOCAL) == ["127.0.0.1"]


def test_allow_private_cannot_come_from_profile_config():
    with pytest.raises(ConfigError):
        pack_config({"crawl": {"allow_private": True}})
    with pytest.raises(ConfigError):
        pack_config({"network": {"allow_private": True}})


def test_connection_falls_back_to_the_next_checked_address(serve_site, fake_dns, outbound_connections):
    outbound_connections.clear()
    site = serve_site({"/": Route(body="<p>second address</p>")})
    fake_dns({"shop.example": fixed(DEAD_PUBLIC_IP, PUBLIC_IP)})
    with open_checked_connection("shop.example", port_of(site), PUBLIC_ANY_PORT, 5):
        pass
    assert outbound_connections == [(DEAD_PUBLIC_IP, port_of(site)), (PUBLIC_IP, port_of(site))]
    fetched = fetch_httpx(f"http://shop.example:{port_of(site)}/", CRAWL, PUBLIC_ANY_PORT)
    assert fetched.html == "<p>second address</p>"


def test_httpx_fetch_blocks_local_site_by_default(shop_site):
    with pytest.raises(FetchError, match=re.escape("blocked_address: 127.0.0.1")):
        fetch_httpx(shop_site + "/", CRAWL, PUBLIC_ANY_PORT)


def test_httpx_connects_to_the_checked_address(serve_site, fake_dns, outbound_connections):
    site = serve_site({"/": Route(body="<p>public</p>")})
    fake_dns({"shop.example": fixed(PUBLIC_IP)})
    fetched = fetch_httpx(f"http://shop.example:{port_of(site)}/", CRAWL, PUBLIC_ANY_PORT)
    assert fetched.html == "<p>public</p>"
    assert (PUBLIC_IP, port_of(site)) in outbound_connections


def test_httpx_dns_rebinding_cannot_reach_loopback(serve_site, fake_dns, outbound_connections):
    hits = []
    site = serve_site({"/": Route(body="<p>answer</p>")}, hits)
    fake_dns({"rebind.example": rebinding(PUBLIC_IP, "127.0.0.1")})
    fetch_httpx(f"http://rebind.example:{port_of(site)}/", CRAWL, PUBLIC_ANY_PORT)
    with pytest.raises(FetchError, match=re.escape("blocked_address: rebind.example")):
        fetch_httpx(f"http://rebind.example:{port_of(site)}/again", CRAWL, PUBLIC_ANY_PORT)
    assert ("127.0.0.1", port_of(site)) not in outbound_connections
    assert hits == ["/"]


def test_httpx_checks_every_redirect_hop(serve_site, fake_dns, outbound_connections):
    internal_hits = []
    internal = serve_site({"/latest/": Route(body="secret")}, internal_hits)
    location = f"http://metadata.internal:{port_of(internal)}/latest/"
    entry = serve_site({"/": Route(body="", status=302, location=location)})
    fake_dns({"shop.example": fixed(PUBLIC_IP), "metadata.internal": fixed("169.254.169.254")})
    with pytest.raises(FetchError, match=re.escape("blocked_address: metadata.internal")):
        fetch_httpx(f"http://shop.example:{port_of(entry)}/", CRAWL, PUBLIC_ANY_PORT)
    assert internal_hits == []


def test_httpx_follows_public_redirects(serve_site, fake_dns):
    final = serve_site({"/": Route(body="<p>ok</p>")})
    entry = serve_site({"/": Route(body="", status=301, location=f"http://www.shop.example:{port_of(final)}/")})
    fake_dns({"shop.example": fixed(PUBLIC_IP), "www.shop.example": fixed(PUBLIC_IP)})
    fetched = fetch_httpx(f"http://shop.example:{port_of(entry)}/", CRAWL, PUBLIC_ANY_PORT)
    assert fetched.final_url == f"http://www.shop.example:{port_of(final)}/"
    assert fetched.html == "<p>ok</p>"


def test_httpx_fails_a_trickling_response_at_the_deadline(serve_site):
    site = serve_site({"/": Route(body="x" * 30, trickle_seconds=1)})
    crawl = pack_config({"crawl": {"request_timeout": 2}}).crawl
    with pytest.raises(FetchError, match="response deadline exceeded"):
        fetch_httpx(site + "/", crawl, ALLOW_LOCAL)


def test_httpx_caps_the_response_body(serve_site, monkeypatch):
    monkeypatch.setattr(fetching, "MAX_BODY_BYTES", 100)
    site = serve_site({"/": Route(body="<p>" + "x" * 1000 + "</p>")})
    with pytest.raises(FetchError, match="response body over 100 bytes"):
        fetch_httpx(site + "/", CRAWL, ALLOW_LOCAL)


def test_httpx_chains_through_an_upstream_proxy(serve_site):
    site = serve_site({"/": Route(body="<p>via proxy</p>")})
    with GuardProxy(ALLOW_LOCAL, None, 5) as upstream:
        crawl = pack_config({"crawl": {"proxy_url": upstream.url}}).crawl
        assert fetch_httpx(site + "/", crawl, ALLOW_LOCAL).html == "<p>via proxy</p>"


def test_httpx_with_upstream_proxy_still_refuses_private_destinations(serve_site, fake_dns, outbound_connections):
    hits = []
    site = serve_site({"/": Route(body="<p>internal</p>")}, hits)
    fake_dns({"proxy.example": fixed(PUBLIC_IP)})
    with GuardProxy(ALLOW_LOCAL, None, 5) as upstream:
        proxy_url = f"http://proxy.example:{port_of(upstream.url)}"
        crawl = pack_config({"crawl": {"proxy_url": proxy_url}}).crawl
        with pytest.raises(FetchError, match=re.escape("blocked_address: 127.0.0.1")):
            fetch_httpx(site + "/", crawl, PUBLIC_ANY_PORT)
    assert hits == []
    assert [port for _, port in outbound_connections if port == port_of(site)] == []


def test_private_upstream_proxy_is_refused_and_named(serve_site):
    site = serve_site({"/": Route(body="<p>never</p>")})
    with GuardProxy(ALLOW_LOCAL, None, 5) as upstream:
        crawl = pack_config({"crawl": {"proxy_url": upstream.url}}).crawl
        with pytest.raises(FetchError, match=re.escape("blocked_upstream_proxy: blocked_address: 127.0.0.1")):
            fetch_httpx(f"http://{PUBLIC_IP}:{port_of(site)}/", crawl, PUBLIC_ANY_PORT)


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
    with GuardProxy(PUBLIC_ANY_PORT, None, 5) as proxy:
        response = tunnel_request(proxy.url, f"127.0.0.1:{port_of(site)}")
        assert response.startswith(b"HTTP/1.1 403")
        assert proxy.verdict_for(f"https://127.0.0.1:{port_of(site)}/") == "blocked_address: 127.0.0.1"


def test_crawl_and_webhook_port_sets():
    assert NetworkPolicy().ports == CRAWL_PORTS == {80, 443, 8080, 8443}
    assert WEBHOOK_POLICY.ports == WEBHOOK_PORTS == {443, 8443}
    assert WEBHOOK_POLICY.allow_private is False


@pytest.mark.parametrize(("policy", "port"), [(NetworkPolicy(), 22), (NetworkPolicy(), 5432), (WEBHOOK_POLICY, 80)])
def test_ports_outside_the_policy_are_refused(policy, port):
    with pytest.raises(BlockedAddressError, match=f"^blocked_port: {port}$"):
        policy.require_port(port)


@pytest.mark.parametrize(("policy", "port"), [(NetworkPolicy(), 8080), (WEBHOOK_POLICY, 8443), (PUBLIC_ANY_PORT, 22)])
def test_ports_inside_the_policy_pass(policy, port):
    policy.require_port(port)


def test_httpx_fetch_to_a_port_outside_the_crawl_ports_is_refused(serve_site, fake_dns, outbound_connections):
    hits = []
    site = serve_site({"/": Route(body="<p>ssh?</p>")}, hits)
    fake_dns({"shop.example": fixed(PUBLIC_IP)})
    with pytest.raises(FetchError, match=re.escape(f"blocked_port: {port_of(site)}")):
        fetch_httpx(f"http://shop.example:{port_of(site)}/", CRAWL, NetworkPolicy())
    assert hits == []
    assert [address for address, _ in outbound_connections if address == PUBLIC_IP] == []


def test_proxy_refuses_connect_to_a_port_outside_the_policy_and_records_why(fake_dns):
    fake_dns({"shop.example": fixed(PUBLIC_IP)})
    with GuardProxy(NetworkPolicy(), None, 5) as proxy:
        assert tunnel_request(proxy.url, "shop.example:22").startswith(b"HTTP/1.1 403")
        assert proxy.verdict_for("https://shop.example:22/") == "blocked_port: 22"


def test_the_upstream_proxy_hop_is_not_limited_to_crawl_ports(serve_site):
    site = serve_site({"/": Route(body="<p>via proxy</p>")})
    only_the_site = NetworkPolicy(allow_private=True, ports=frozenset({port_of(site)}))
    with GuardProxy(ALLOW_LOCAL, None, 5) as upstream:
        crawl = pack_config({"crawl": {"proxy_url": upstream.url}}).crawl
        assert fetch_httpx(site + "/", crawl, only_the_site).html == "<p>via proxy</p>"
