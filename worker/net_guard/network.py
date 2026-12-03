from __future__ import annotations

import ipaddress
import socket
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict

ALLOWED_SCHEMES = frozenset({"http", "https"})
DEFAULT_PORTS = {"http": 80, "https": 443}
CRAWL_PORTS = frozenset({80, 443, 8080, 8443})
WEBHOOK_PORTS = frozenset({443, 8443})


class BlockedAddressError(Exception):
    pass


class NetworkPolicy(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)

    allow_private: bool = False
    ports: frozenset[int] | None = CRAWL_PORTS

    def require_port(self, port: int) -> None:
        if self.ports is not None and port not in self.ports:
            raise BlockedAddressError(f"blocked_port: {port}")


WEBHOOK_POLICY = NetworkPolicy(ports=WEBHOOK_PORTS)


_NAT64 = ipaddress.ip_network("64:ff9b::/96")
_REFUSED_IPV6 = tuple(
    ipaddress.ip_network(network) for network in ("::/96", "64:ff9b:1::/48", "2001::/32", "fec0::/10")
)


def _embedded_ipv4(ip: ipaddress.IPv6Address) -> ipaddress.IPv4Address | None:
    if ip.ipv4_mapped is not None:
        return ip.ipv4_mapped
    if ip.sixtofour is not None:
        return ip.sixtofour
    if ip in _NAT64:
        return ipaddress.IPv4Address(int(ip) & 0xFFFFFFFF)
    return None


def is_public_address(address: str) -> bool:
    ip = ipaddress.ip_address(address)
    if isinstance(ip, ipaddress.IPv6Address):
        embedded = _embedded_ipv4(ip)
        if embedded is None and any(ip in network for network in _REFUSED_IPV6):
            return False
        ip = embedded or ip
    return ip.is_global and not ip.is_multicast


def resolve(host: str, port: int) -> list[str]:
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except (OSError, UnicodeError) as exc:
        raise BlockedAddressError(f"unresolvable_host: {host}") from exc
    addresses = list(dict.fromkeys(info[4][0] for info in infos))
    if not addresses:
        raise BlockedAddressError(f"unresolvable_host: {host}")
    return addresses


def checked_addresses(host: str, port: int, policy: NetworkPolicy) -> list[str]:
    addresses = resolve(host, port)
    if not policy.allow_private and not all(is_public_address(address) for address in addresses):
        raise BlockedAddressError(f"blocked_address: {host}")
    return addresses


def open_checked_connection(host: str, port: int, policy: NetworkPolicy, timeout: float | None) -> socket.socket:
    failure: OSError | None = None
    for address in checked_addresses(host, port, policy):
        try:
            return socket.create_connection((address, port), timeout)
        except OSError as exc:
            failure = exc
    raise failure


def url_host_port(url: str) -> tuple[str, int]:
    parts = urlsplit(url)
    if parts.scheme not in ALLOWED_SCHEMES:
        raise BlockedAddressError(f"blocked_scheme: {parts.scheme}")
    if not parts.hostname:
        raise BlockedAddressError(f"blocked_address: {url}")
    return parts.hostname, parts.port or DEFAULT_PORTS[parts.scheme]
