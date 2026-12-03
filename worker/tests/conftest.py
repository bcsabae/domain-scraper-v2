from __future__ import annotations

import socket
from collections.abc import Callable, Iterator
from contextlib import ExitStack

import pytest

from tests.stack import Stack, StackUnavailable, read_stack
from tests.support import PUBLIC_IP, Answers, fake_getaddrinfo, is_local_address, running_site, shop_routes


@pytest.fixture
def serve_site() -> Iterator[Callable[..., str]]:
    with ExitStack() as stack:
        yield lambda routes, hits=None: stack.enter_context(running_site(routes, hits))


@pytest.fixture
def shop_site(serve_site: Callable[..., str]) -> str:
    return serve_site(shop_routes())


@pytest.fixture
def fake_dns(monkeypatch: pytest.MonkeyPatch) -> Callable[[dict[str, Answers]], None]:
    def install(answers: dict[str, Answers]) -> None:
        monkeypatch.setattr(socket, "getaddrinfo", fake_getaddrinfo(answers))

    return install


@pytest.fixture(autouse=True)
def outbound_connections(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, int]]:
    connections: list[tuple[str, int]] = []
    real_create_connection = socket.create_connection

    def create_connection(address, *args, **kwargs):
        host, port = address[0], address[1]
        connections.append((host, port))
        if host == PUBLIC_IP:
            return real_create_connection(("127.0.0.1", port), *args, **kwargs)
        if not is_local_address(host):
            raise ConnectionRefusedError(f"tests never reach {host}")
        return real_create_connection(address, *args, **kwargs)

    monkeypatch.setattr(socket, "create_connection", create_connection)
    return connections


@pytest.fixture(scope="session")
def stack() -> Stack:
    try:
        return read_stack()
    except StackUnavailable as error:
        pytest.fail(str(error), pytrace=False)
