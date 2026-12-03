from __future__ import annotations

from typing import Any

from outreach_worker.settings import Settings, load_settings

BASE_ENVIRONMENT = {
    "SUPABASE_URL": "http://127.0.0.1:54321",
    "SUPABASE_PUBLISHABLE_KEY": "sb_publishable_test",
    "WORKER_EMAIL": "worker@example.test",
    "WORKER_PASSWORD": "worker-password-123",
    "WORKSPACE_ID": "00000000-0000-0000-0000-000000000001",
    "WORKER_KINDS": "registry,enrich,send,sync",
}
PROVIDER_ENVIRONMENT = {
    "BESZAMOLO_URL": "https://registry.internal.test",
    "BESZAMOLO_USER": "registry-user",
    "BESZAMOLO_PASSWORD": "registry pass/+&=word",
    "LLM_BASE_URL": "https://llm.internal.test/v1",
    "LLM_API_KEY": "llm-key/+&=secret",
    "SERPAPI_KEY": "serp key/+&=secret",
    "GOOGLE_CLIENT_ID": "client-id.apps.googleusercontent.com",
    "GOOGLE_CLIENT_SECRET": "google client/+&=secret",
}


def provider_settings(**overrides: str) -> Settings:
    environment = BASE_ENVIRONMENT | PROVIDER_ENVIRONMENT | overrides
    return load_settings({key: value for key, value in environment.items() if value})


def enricher(kind: str, config: dict[str, Any], writes: list[str]) -> dict[str, Any]:
    return {"id": "enricher-1", "kind": kind, "config": config, "writes": writes}
