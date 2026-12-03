from __future__ import annotations

from uuid import UUID

import pytest

from intel_framework import NetworkPolicy
from outreach_worker.app import EXIT_BAD_SETTINGS, StartupError, checked_registry, main
from outreach_worker.environment import SettingsError
from outreach_worker.kinds import HANDLER_FACTORIES, build_registry
from outreach_worker.kinds.backfill import backfill
from outreach_worker.kinds.crawl import CrawlHandler
from outreach_worker.kinds.kind_setup import KindSetup
from outreach_worker.kinds.purge import purge
from outreach_worker.kinds.webhook import WebhookHandler
from outreach_worker.redaction import Redactor
from outreach_worker.settings import load_settings

WORKSPACE = "8d1f8c1e-0000-4000-8000-000000000001"


def environment(kinds: str) -> dict[str, str]:
    return {
        "SUPABASE_URL": "http://127.0.0.1:54321",
        "SUPABASE_PUBLISHABLE_KEY": "sb_publishable_abc",
        "WORKER_EMAIL": "worker@example.test",
        "WORKER_PASSWORD": "correct-horse-battery",
        "WORKSPACE_ID": WORKSPACE,
        "WORKER_KINDS": kinds,
    }


def setup_for(kinds: str) -> KindSetup:
    return KindSetup(load_settings(environment(kinds)), environment(kinds), Redactor())


def test_every_job_kind_of_the_contract_has_a_handler():
    assert sorted(kind for kind, _ in HANDLER_FACTORIES) == sorted(
        ["crawl", "backfill", "purge", "webhook", "registry", "enrich", "send", "sync"]
    )
    registry = build_registry(setup_for("crawl,backfill,purge,webhook"))
    assert registry.missing(["crawl", "backfill", "purge", "webhook"]) == []
    assert registry.handler_for("backfill") is backfill
    assert registry.handler_for("purge") is purge
    assert isinstance(registry.handler_for("webhook"), WebhookHandler)


def test_the_crawl_handler_names_objects_in_the_workers_workspace_with_the_default_policy():
    handler = build_registry(setup_for("crawl")).handler_for("crawl")
    assert isinstance(handler, CrawlHandler)
    assert handler._workspace_id == UUID(WORKSPACE)
    assert handler._policy == NetworkPolicy()


def test_only_claimed_kinds_are_built():
    built: list[str] = []

    def factory(kind):
        return lambda setup: built.append(kind) or (lambda job, control: {})

    registry = build_registry(setup_for("purge"), [("crawl", factory("crawl")), ("purge", factory("purge"))])
    assert built == ["purge"]
    assert registry.missing(["crawl"]) == ["crawl"]


def test_a_claimed_kind_without_a_factory_stops_the_start():
    with pytest.raises(StartupError, match=r"no handler registered for job kinds \['purge'\]") as error:
        checked_registry(setup_for("purge"), build_registry(setup_for("purge"), []))
    assert error.value.exit_code == EXIT_BAD_SETTINGS


def test_a_factory_refusing_its_settings_stops_the_start(monkeypatch, caplog):
    def refuse(setup):
        raise SettingsError("MISSING_PROVIDER_KEY: required")

    monkeypatch.setattr("outreach_worker.app.build_registry", lambda setup: build_registry(setup, [("purge", refuse)]))
    assert main(environment("purge")) == EXIT_BAD_SETTINGS
    assert "invalid settings: MISSING_PROVIDER_KEY: required" in caplog.text
