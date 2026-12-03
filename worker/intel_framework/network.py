from __future__ import annotations

import ipaddress
import socket
from urllib.parse import urlsplit

from .strict import StrictModel

ALLOWED_SCHEMES = frozenset({"http", "https"})
DEFAULT_PORTS = {"http": 80, "https": 443}


class BlockedAddressError(Exception):
    pass


class NetworkPolicy(StrictModel):
    allow_private: bool = False


def is_public_address(address: str) -> bool:
    ip = ipaddress.ip_address(address)
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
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


def checked_address(host: str, port: int, policy: NetworkPolicy) -> str:
    addresses = resolve(host, port)
    if not policy.allow_private and not all(is_public_address(address) for address in addresses):
        raise BlockedAddressError(f"blocked_address: {host}")
    return addresses[0]


def open_checked_connection(host: str, port: int, policy: NetworkPolicy, timeout: float | None) -> socket.socket:
    return socket.create_connection((checked_address(host, port, policy), port), timeout)


def url_host_port(url: str) -> tuple[str, int]:
    parts = urlsplit(url)
    if parts.scheme not in ALLOWED_SCHEMES:
        raise BlockedAddressError(f"blocked_scheme: {parts.scheme}")
    if not parts.hostname:
        raise BlockedAddressError(f"blocked_address: {url}")
    return parts.hostname, parts.port or DEFAULT_PORTS[parts.scheme]


class UrlGuard:
    def __init__(self, policy: NetworkPolicy) -> None:
        self._policy = policy
        self._verdicts: dict[tuple[str, int], str | None] = {}

    def verdict(self, url: str) -> str | None:
        try:
            host, port = url_host_port(url)
        except BlockedAddressError as exc:
            return str(exc)
        if (host, port) not in self._verdicts:
            self._verdicts[(host, port)] = self._host_verdict(host, port)
        return self._verdicts[(host, port)]

    def check(self, url: str) -> None:
        verdict = self.verdict(url)
        if verdict is not None:
            raise BlockedAddressError(verdict)

    def _host_verdict(self, host: str, port: int) -> str | None:
        try:
            checked_address(host, port, self._policy)
        except BlockedAddressError as exc:
            return str(exc)
        return None
