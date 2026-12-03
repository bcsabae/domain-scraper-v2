from __future__ import annotations

import base64
import json
import socket
from pathlib import Path
from uuid import UUID

import pytest

from outreach_worker.app import EXIT_BAD_SETTINGS, EXIT_CRASHED, StartupError, health_server, main
from outreach_worker.environment import SettingsError
from outreach_worker.handlers import HandlerRegistry
from outreach_worker.settings import (
    CONTAINER_STOP_SECONDS,
    MAX_LEASE_SECONDS,
    MIN_LEASE_SECONDS,
    SHUTDOWN_RELEASE_SECONDS,
    SHUTDOWN_REPORT_JOIN_SECONDS,
    is_service_key,
    load_settings,
)

WORKSPACE = "8d1f8c1e-0000-4000-8000-000000000001"
PASSWORD = "correct-horse-battery"


def fake_jwt(role: str) -> str:
    def part(data: dict) -> str:
        return base64.urlsafe_b64encode(json.dumps(data).encode()).decode().rstrip("=")

    return f"{part({'alg': 'HS256'})}.{part({'role': role})}.signature"


def environment(**overrides: str) -> dict[str, str]:
    values = {
        "SUPABASE_URL": "http://127.0.0.1:54321/",
        "SUPABASE_PUBLISHABLE_KEY": "sb_publishable_abc",
        "WORKER_EMAIL": "worker@example.test",
        "WORKER_PASSWORD": PASSWORD,
        "WORKSPACE_ID": WORKSPACE,
        "WORKER_KINDS": "crawl, send",
    }
    return values | overrides


def test_valid_environment_with_defaults():
    settings = load_settings(environment())
    assert settings.supabase_url == "http://127.0.0.1:54321"
    assert settings.workspace_id == UUID(WORKSPACE)
    assert settings.kinds == ("crawl", "send")
    assert settings.limits() == {"crawl": 2, "send": 4}
    assert settings.lease_seconds == 300
    assert settings.renew_interval() == 100
    assert settings.poll_seconds == 5
    assert (settings.health_host, settings.health_port) == ("127.0.0.1", 8080)
    assert settings.worker_name
    assert settings.work_dir.name == "outreach-worker"


def test_explicit_values_are_parsed():
    settings = load_settings(
        environment(
            WORKER_CONCURRENCY="crawl=3, send=1",
            WORKER_NAME=" box-1 ",
            LEASE_SECONDS="60",
            POLL_SECONDS="0.5",
            SHUTDOWN_GRACE_SECONDS="10",
            HEALTH_HOST="0.0.0.0",
            HEALTH_PORT="9000",
            WORK_DIR="/tmp/jobs",
        )
    )
    assert settings.limits() == {"crawl": 3, "send": 1}
    assert settings.worker_name == "box-1"
    assert settings.renew_interval() == 20
    assert settings.renew_timeout() == 10
    assert settings.poll_seconds == 0.5
    assert settings.shutdown_grace_seconds == 10
    assert settings.health_port == 9000
    assert settings.work_dir == Path("/tmp/jobs")


def test_missing_values_name_the_variables_without_echoing_secrets():
    with pytest.raises(SettingsError) as error:
        load_settings({"WORKER_PASSWORD": PASSWORD, "WORKER_KINDS": "crawl"})
    message = str(error.value)
    for name in ("SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "WORKER_EMAIL", "WORKSPACE_ID"):
        assert name in message
    assert PASSWORD not in message


@pytest.mark.parametrize(
    ("overrides", "variable"),
    [
        ({"SUPABASE_URL": "ftp://host"}, "SUPABASE_URL"),
        ({"WORKSPACE_ID": "not-a-uuid"}, "WORKSPACE_ID"),
        ({"WORKER_KINDS": " , "}, "WORKER_KINDS"),
        ({"WORKER_CONCURRENCY": "crawl"}, "WORKER_CONCURRENCY"),
        ({"WORKER_CONCURRENCY": "crawl=0"}, "WORKER_CONCURRENCY"),
        ({"WORKER_CONCURRENCY": "sync=2"}, "WORKER_CONCURRENCY"),
        ({"LEASE_SECONDS": "29"}, "LEASE_SECONDS"),
        ({"LEASE_SECONDS": "3601"}, "LEASE_SECONDS"),
        ({"SUPABASE_URL": "http://db.example.com"}, "SUPABASE_URL"),
        ({"SUPABASE_URL": "http://[2001:db8::1]:54321"}, "SUPABASE_URL"),
        ({"POLL_SECONDS": "0"}, "POLL_SECONDS"),
        ({"HEALTH_PORT": "70000"}, "HEALTH_PORT"),
    ],
)
def test_invalid_values_are_refused(overrides, variable):
    with pytest.raises(SettingsError, match=variable):
        load_settings(environment(**overrides))


def test_shutdown_must_finish_before_the_container_is_killed():
    longest_grace = CONTAINER_STOP_SECONDS - SHUTDOWN_RELEASE_SECONDS - SHUTDOWN_REPORT_JOIN_SECONDS
    assert load_settings(environment(SHUTDOWN_GRACE_SECONDS=str(longest_grace - 1))).shutdown_grace_seconds
    with pytest.raises(SettingsError, match=r"SHUTDOWN_GRACE_SECONDS: .*container stop timeout"):
        load_settings(environment(SHUTDOWN_GRACE_SECONDS=str(longest_grace)))


@pytest.mark.parametrize("key", ["sb_secret_abc", fake_jwt("service_role")])
def test_the_service_key_is_refused(key):
    with pytest.raises(SettingsError, match=r"SUPABASE_PUBLISHABLE_KEY: .*never the service key") as error:
        load_settings(environment(SUPABASE_PUBLISHABLE_KEY=key))
    assert key not in str(error.value)


def test_publishable_and_anon_keys_are_accepted():
    assert not is_service_key("sb_publishable_abc")
    assert not is_service_key(fake_jwt("anon"))
    assert not is_service_key("a.b.c")


def test_secrets_stay_out_of_repr():
    settings = load_settings(environment(SUPABASE_PUBLISHABLE_KEY="sb_publishable_hidden"))
    assert PASSWORD not in repr(settings)
    assert "sb_publishable_hidden" not in repr(settings)


def test_the_worker_refuses_to_start_without_a_handler_for_every_kind(caplog):
    registry = HandlerRegistry({"crawl": lambda job, control: {}})
    assert main(environment(), registry) == EXIT_BAD_SETTINGS
    assert "no handler registered for job kinds ['send']" in caplog.text


def test_the_worker_refuses_to_start_with_invalid_settings(caplog):
    assert main({"WORKER_KINDS": "crawl"}, HandlerRegistry()) == EXIT_BAD_SETTINGS
    assert "invalid settings" in caplog.text


class HealthlessWorker:
    def health(self):
        return True, {}


def test_a_health_port_in_use_is_a_startup_error():
    with socket.socket() as taken:
        taken.bind(("127.0.0.1", 0))
        taken.listen()
        settings = load_settings(environment(HEALTH_PORT=str(taken.getsockname()[1])))
        with pytest.raises(StartupError, match="health endpoint cannot listen") as error:
            health_server(settings, HealthlessWorker())
    assert error.value.exit_code == EXIT_BAD_SETTINGS


def test_an_unexpected_crash_exits_with_its_own_code_and_a_masked_message(monkeypatch, caplog):
    class CrashingWorker:
        def __init__(self, *args, **kwargs) -> None:
            pass

        def health(self):
            return False, {}

        def run(self) -> None:
            raise RuntimeError(f"exploded near {PASSWORD}")

    monkeypatch.setattr("outreach_worker.app.first_login", lambda api: None)
    monkeypatch.setattr("outreach_worker.app.Worker", CrashingWorker)
    registry = HandlerRegistry({"crawl": lambda job, control: {}, "send": lambda job, control: {}})
    assert main(environment(HEALTH_PORT="0"), registry) == EXIT_CRASHED
    assert "worker crashed: RuntimeError: exploded near ***" in caplog.text
    assert PASSWORD not in caplog.text


@pytest.mark.parametrize(
    "url",
    [
        "https://project.supabase.co",
        "http://127.0.0.1:54321",
        "http://127.8.0.1:54321",
        "http://[::1]:54321",
        "http://localhost:54321",
        "http://host.docker.internal:54321",
        "http://kong:8000",
    ],
)
def test_plain_http_is_accepted_only_for_local_hosts(url):
    assert load_settings(environment(SUPABASE_URL=url)).supabase_url == url


def test_job_kinds_are_not_checked_by_the_settings():
    assert load_settings(environment(WORKER_KINDS="crawl,teleport")).kinds == ("crawl", "teleport")


def test_the_lease_limits_match_the_database():
    assert load_settings(environment(LEASE_SECONDS="3600")).lease_seconds == MAX_LEASE_SECONDS == 3600
    assert load_settings(environment(LEASE_SECONDS="30")).lease_seconds == MIN_LEASE_SECONDS == 30
