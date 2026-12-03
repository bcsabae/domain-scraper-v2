from __future__ import annotations

from collections.abc import Iterable

import httpcore
import httpx

from .network import NetworkPolicy, checked_address


class GuardedBackend(httpcore.SyncBackend):
    def __init__(self, policy: NetworkPolicy) -> None:
        self._policy = policy

    def connect_tcp(
        self,
        host: str,
        port: int,
        timeout: float | None = None,
        local_address: str | None = None,
        socket_options: Iterable[httpcore.SOCKET_OPTION] | None = None,
    ) -> httpcore.NetworkStream:
        address = checked_address(host, port, self._policy)
        return super().connect_tcp(address, port, timeout, local_address, socket_options)


def _pool(policy: NetworkPolicy, proxy_url: str | None) -> httpcore.ConnectionPool:
    backend = GuardedBackend(policy)
    ssl_context = httpx.create_ssl_context()
    if proxy_url is None:
        return httpcore.ConnectionPool(ssl_context=ssl_context, network_backend=backend)
    proxy = httpx.Proxy(proxy_url)
    return httpcore.HTTPProxy(
        proxy_url=httpcore.URL(
            scheme=proxy.url.raw_scheme, host=proxy.url.raw_host, port=proxy.url.port, target=proxy.url.raw_path
        ),
        proxy_auth=proxy.raw_auth,
        proxy_headers=proxy.headers.raw,
        ssl_context=ssl_context,
        network_backend=backend,
    )


class GuardedTransport(httpx.HTTPTransport):
    def __init__(self, policy: NetworkPolicy, proxy_url: str | None) -> None:
        self._pool = _pool(policy, proxy_url)
