from __future__ import annotations

import httpx
import pytest

from outreach_worker.health import HealthServer


@pytest.fixture
def serve():
    servers: list[HealthServer] = []

    def start(report):
        server = HealthServer("127.0.0.1", 0, report)
        server.start()
        servers.append(server)
        return f"http://127.0.0.1:{server.port}"

    yield start
    for server in servers:
        server.stop()


def test_healthy_reports_200_with_the_body(serve):
    url = serve(lambda: (True, {"status": "ok", "running": {"crawl": 1}}))
    response = httpx.get(f"{url}/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "running": {"crawl": 1}}
    assert response.headers["content-type"] == "application/json"


def test_unhealthy_reports_503(serve):
    url = serve(lambda: (False, {"status": "unavailable"}))
    response = httpx.get(f"{url}/health")
    assert response.status_code == 503
    assert response.json() == {"status": "unavailable"}


def test_other_paths_are_404(serve):
    url = serve(lambda: (True, {}))
    assert httpx.get(f"{url}/").status_code == 404
    assert httpx.get(f"{url}/health/x").status_code == 404
