from __future__ import annotations

import socket
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest

from outreach_worker.health import (
    EXIT_HEALTHY,
    EXIT_UNHEALTHY,
    EXIT_USAGE,
    PROBE_FLAG,
    PROBE_TIMEOUT_SECONDS,
    HealthServer,
    main,
    probe,
)

WORKER_ROOT = Path(__file__).resolve().parents[1]


def closed_port() -> int:
    with socket.socket() as unused:
        unused.bind(("127.0.0.1", 0))
        return unused.getsockname()[1]


@pytest.fixture
def serve():
    servers: list[HealthServer] = []

    def start(report):
        server = HealthServer("127.0.0.1", 0, report)
        server.start()
        servers.append(server)
        return server.port

    yield start
    for server in servers:
        server.stop()


def test_healthy_reports_200_with_the_body(serve):
    url = f"http://127.0.0.1:{serve(lambda: (True, {'status': 'ok', 'running': {'crawl': 1}}))}"
    response = httpx.get(f"{url}/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "running": {"crawl": 1}}
    assert response.headers["content-type"] == "application/json"


def test_unhealthy_reports_503(serve):
    url = f"http://127.0.0.1:{serve(lambda: (False, {'status': 'unavailable'}))}"
    response = httpx.get(f"{url}/health")
    assert response.status_code == 503
    assert response.json() == {"status": "unavailable"}


def test_other_paths_are_404(serve):
    url = f"http://127.0.0.1:{serve(lambda: (True, {}))}"
    assert httpx.get(f"{url}/").status_code == 404
    assert httpx.get(f"{url}/health/x").status_code == 404


def probe_environment(port: int) -> dict[str, str]:
    return {"HEALTH_HOST": "127.0.0.1", "HEALTH_PORT": str(port)}


def test_the_probe_passes_on_a_healthy_worker(serve):
    assert probe(probe_environment(serve(lambda: (True, {})))) == EXIT_HEALTHY


def test_the_probe_fails_on_an_unhealthy_worker(serve):
    assert probe(probe_environment(serve(lambda: (False, {})))) == EXIT_UNHEALTHY


def test_the_probe_fails_when_nothing_listens():
    started = time.monotonic()
    assert probe(probe_environment(closed_port())) == EXIT_UNHEALTHY
    assert time.monotonic() - started < PROBE_TIMEOUT_SECONDS


def test_the_probe_fails_on_invalid_health_settings():
    assert probe({"HEALTH_PORT": "not-a-port"}) == EXIT_UNHEALTHY


def test_the_probe_needs_its_flag(serve):
    assert main([], probe_environment(serve(lambda: (True, {})))) == EXIT_USAGE


def test_the_probe_runs_as_a_module_with_the_worker_defaults_overridden_by_the_environment(serve):
    port = serve(lambda: (True, {}))
    command = [sys.executable, "-m", "outreach_worker.health", PROBE_FLAG]
    answer = subprocess.run(
        command, env=probe_environment(port), capture_output=True, text=True, timeout=30, cwd=WORKER_ROOT
    )
    assert answer.returncode == EXIT_HEALTHY, answer.stderr
