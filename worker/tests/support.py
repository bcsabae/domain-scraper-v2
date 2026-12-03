from __future__ import annotations

import ipaddress
import socket
import struct
import threading
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from crawl_engine import CrawlResult, CrawlTarget, EngineConfig
from crawl_engine.job import resolve_job_config
from crawl_engine.parsing import parse_page
from net_guard import NetworkPolicy
from tests.pack import pack_profile

SITE_DIR = Path(__file__).parent / "fixtures" / "site"
NOT_FOUND_HTML = "<html><head><title>404</title></head><body>Nem található</body></html>"
ALLOW_LOCAL = NetworkPolicy(allow_private=True, ports=None)
PUBLIC_ANY_PORT = NetworkPolicy(ports=None)
PUBLIC_IP = "93.184.215.14"
DEAD_PUBLIC_IP = "93.184.215.99"
OBJECT_PREFIX = "workspace-1/job-1"

SHOP_ROUTES = {
    "/": "index.html",
    "/kapcsolat": "kapcsolat.html",
    "/impresszum": "impresszum.html",
    "/termek/szek": "termek-szek.html",
    "/kosar": "kosar.html",
}

FIXTURE_PAGES = [
    ("https://www.mintabutor.hu/", "index.html", 0),
    ("https://www.mintabutor.hu/kapcsolat", "kapcsolat.html", 1),
    ("https://www.mintabutor.hu/impresszum", "impresszum.html", 1),
    ("https://www.mintabutor.hu/termek/szek", "termek-szek.html", 1),
    ("https://www.mintabutor.hu/kosar", "kosar.html", 1),
]
FIXTURE_SEED_HOST = "www.mintabutor.hu"


@dataclass(frozen=True)
class Route:
    body: str
    status: int = 200
    delay_seconds: float = 0
    location: str | None = None
    trickle_seconds: float = 0


def site_html(file_name: str) -> str:
    return (SITE_DIR / file_name).read_text(encoding="utf-8")


def site_route(file_name: str) -> Route:
    return Route(body=site_html(file_name))


def shop_routes() -> dict[str, Route]:
    return {path: site_route(name) for path, name in SHOP_ROUTES.items()}


def _handler(routes: dict[str, Route], hits: list[str]) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            self.do_GET()

        def do_GET(self) -> None:
            hits.append(self.path)
            route = routes.get(self.path.split("?")[0], Route(body=NOT_FOUND_HTML, status=404))
            if route.delay_seconds:
                time.sleep(route.delay_seconds)
            body = route.body.encode("utf-8")
            self.send_response(route.status)
            if route.location:
                self.send_header("Location", route.location)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if not route.trickle_seconds:
                self.wfile.write(body)
                return
            for index in range(len(body)):
                try:
                    self.wfile.write(body[index : index + 1])
                    self.wfile.flush()
                except OSError:
                    return
                time.sleep(route.trickle_seconds)

        def log_message(self, format: str, *args: object) -> None:
            return

    return Handler


@contextmanager
def running_site(routes: dict[str, Route], hits: list[str] | None = None) -> Iterator[str]:
    server = ThreadingHTTPServer(("127.0.0.1", 0), _handler(routes, [] if hits is None else hits))
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        yield f"http://127.0.0.1:{server.server_address[1]}"
    finally:
        server.shutdown()
        server.server_close()


def port_of(url: str) -> int:
    return int(url.rsplit(":", 1)[1].split("/")[0])


def pack_config(profile_overrides: dict | None = None) -> EngineConfig:
    return resolve_job_config({"default": pack_profile(), "profile": profile_overrides or {}}, {})


def target(url: str, output_dir: Path) -> CrawlTarget:
    return CrawlTarget(url=url, output_dir=output_dir, object_prefix=OBJECT_PREFIX)


def fixture_crawl(config: EngineConfig) -> CrawlResult:
    fetched_at = datetime(2026, 12, 3, tzinfo=UTC)
    return CrawlResult(
        pages=[parse_page(url, depth, site_html(name), fetched_at, config) for url, name, depth in FIXTURE_PAGES]
    )


def is_local_address(host: str) -> bool:
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return host == "localhost"


Answers = Callable[[], list[str]]


def fixed(*addresses: str) -> Answers:
    return lambda: list(addresses)


def rebinding(first: str, then: str) -> Answers:
    calls = iter([[first]])
    return lambda: next(calls, [then])


def fake_getaddrinfo(answers: dict[str, Answers]) -> Callable[..., list[tuple]]:
    def getaddrinfo(host, port, *args, **kwargs):
        try:
            addresses = [str(ipaddress.ip_address(host))]
        except ValueError:
            if host not in answers:
                raise socket.gaierror(socket.EAI_NONAME, "not found") from None
            addresses = answers[host]()
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (address, port)) for address in addresses]

    return getaddrinfo


_START_OF_FRAME = {0xC0, 0xC1, 0xC2}


def jpeg_size(data: bytes) -> tuple[int, int]:
    assert data[:2] == b"\xff\xd8", "not a JPEG"
    index = 2
    while index < len(data):
        marker, length = data[index + 1], struct.unpack(">H", data[index + 2 : index + 4])[0]
        if marker in _START_OF_FRAME:
            height, width = struct.unpack(">HH", data[index + 5 : index + 9])
            return width, height
        index += 2 + length
    raise AssertionError("no frame header")
