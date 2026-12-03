from __future__ import annotations

import socket
from collections.abc import Callable, Iterator
from contextlib import ExitStack

import pytest

from tests.support import PUBLIC_IP, Answers, Route, fake_getaddrinfo, running_site, shop_routes


@pytest.fixture
def serve_site() -> Iterator[Callable[[dict[str, Route]], str]]:
    with ExitStack() as stack:
        yield lambda routes: stack.enter_context(running_site(routes))


@pytest.fixture
def shop_site(serve_site: Callable[[dict[str, Route]], str]) -> str:
    return serve_site(shop_routes())


@pytest.fixture
def fake_dns(monkeypatch: pytest.MonkeyPatch) -> Callable[[dict[str, Answers]], None]:
    def install(answers: dict[str, Answers]) -> None:
        monkeypatch.setattr(socket, "getaddrinfo", fake_getaddrinfo(answers))

    return install


@pytest.fixture
def public_ip_connections(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, int]]:
    connections: list[tuple[str, int]] = []
    real_create_connection = socket.create_connection

    def create_connection(address, *args, **kwargs):
        connections.append((address[0], address[1]))
        host = "127.0.0.1" if address[0] == PUBLIC_IP else address[0]
        return real_create_connection((host, address[1]), *args, **kwargs)

    monkeypatch.setattr(socket, "create_connection", create_connection)
    return connections
