from __future__ import annotations

import hashlib
import json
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


COMPOSE = WORKER_ROOT.parent / "docker-compose.yml"
WORK_DIR = re.compile(r"WORK_DIR=(?P<path>\S+)")
SECCOMP = re.compile(r"seccomp=worker/(?P<path>seccomp/playwright-(?P<version>[\d.]+)\.json)$", re.M)
PWUSER_ID = "1001"
RECORDED_HASH = re.compile(r"`seccomp/playwright-[\d.]+\.json`.*?SHA-256\s+`(?P<digest>[0-9a-f]{64})`", re.S)


def compose_text() -> str:
    return COMPOSE.read_text()


def test_compose_runs_the_worker_on_a_read_only_root_with_tmpfs_for_scratch_space() -> None:
    text = compose_text()
    work_dir = matched(WORK_DIR, WORKER_ROOT / "Dockerfile", "path")
    assert "    read_only: true\n" in text
    assert "      - /tmp:size=512m,mode=1777\n" in text
    assert f"      - {work_dir}:size=512m,uid={PWUSER_ID},gid={PWUSER_ID},mode=0700\n" in text


def test_compose_keeps_the_privilege_hardening_and_resource_limits() -> None:
    text = compose_text()
    for setting in (
        "init: true",
        "cap_drop:\n      - ALL",
        "no-new-privileges:true",
        "mem_limit:",
        "cpus:",
        "pids_limit:",
    ):
        assert setting in text


def test_the_seccomp_profile_is_pinned_to_the_playwright_version() -> None:
    version = matched(SECCOMP, COMPOSE, "version")
    assert version == matched(PLAYWRIGHT_PIN, WORKER_ROOT / "requirements.txt", "version")


def test_the_referenced_seccomp_profile_ships_and_matches_the_recorded_hash() -> None:
    profile = WORKER_ROOT / matched(SECCOMP, COMPOSE, "path")
    recorded = matched(RECORDED_HASH, WORKER_ROOT / "README.md", "digest")
    assert hashlib.sha256(profile.read_bytes()).hexdigest() == recorded
    assert json.loads(profile.read_text())["defaultAction"] == "SCMP_ACT_ERRNO"


def test_only_sys_chroot_is_added_back() -> None:
    text = compose_text()
    assert text.count("cap_add:") == 1
    added = text.split("cap_add:\n", 1)[1].split("\n    ", 1)[0]
    assert added.strip() == "- SYS_CHROOT"
