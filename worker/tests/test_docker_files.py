from __future__ import annotations

import re
from pathlib import Path

from outreach_worker.settings import CONTAINER_STOP_SECONDS

WORKER_ROOT = Path(__file__).resolve().parents[1]
BASE_IMAGE = re.compile(r"^FROM mcr\.microsoft\.com/playwright/python:v(?P<version>[\d.]+)-\w+@sha256:\w+$", re.M)
PLAYWRIGHT_PIN = re.compile(r"^playwright==(?P<version>[\d.]+)", re.M)
STOP_GRACE = re.compile(r"^\s+stop_grace_period: (?P<seconds>\d+)s$", re.M)


def matched(pattern: re.Pattern[str], path: Path, group: str) -> str:
    found = pattern.search(path.read_text())
    assert found is not None, f"{pattern.pattern} not found in {path.name}"
    return found[group]


def test_the_base_image_carries_the_pinned_playwright_version() -> None:
    image = matched(BASE_IMAGE, WORKER_ROOT / "Dockerfile", "version")
    assert image == matched(PLAYWRIGHT_PIN, WORKER_ROOT / "requirements.txt", "version")


def test_compose_gives_the_worker_the_stop_timeout_its_settings_are_checked_against() -> None:
    seconds = matched(STOP_GRACE, WORKER_ROOT.parent / "docker-compose.yml", "seconds")
    assert int(seconds) == CONTAINER_STOP_SECONDS


def test_the_health_check_uses_the_worker_probe() -> None:
    assert '"-m", "outreach_worker.health", "--probe"' in (WORKER_ROOT / "Dockerfile").read_text()
