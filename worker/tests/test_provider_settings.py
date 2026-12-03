from __future__ import annotations

import json
from urllib.parse import quote, quote_plus

import pytest

from outreach_worker.kinds.enrich import EnrichHandler, enrich_handler
from outreach_worker.kinds.gmail_send import SendHandler, send_handler
from outreach_worker.kinds.gmail_sync import SyncHandler, sync_handler
from outreach_worker.kinds.registry import RegistryHandler, registry_handler
from outreach_worker.redaction import MASK, Redactor
from outreach_worker.settings import SettingsError, load_settings
from tests.provider_fakes import BASE_ENVIRONMENT, PROVIDER_ENVIRONMENT, provider_settings

SECRET = 'p@ss word/+&="x"'


def test_redactor_masks_raw_url_quoted_and_json_escaped_forms() -> None:
    redactor = Redactor()
    redactor.add(SECRET, None, "")
    text = f"{SECRET} {quote(SECRET, safe='')} {quote(SECRET)} {quote_plus(SECRET)} {json.dumps(SECRET)}"
    assert redactor.redact(text) == f'{MASK} {MASK} {MASK} {MASK} "{MASK}"'


def test_worker_without_provider_settings_still_loads() -> None:
    settings = load_settings(BASE_ENVIRONMENT)
    assert (settings.serpapi_key, settings.llm_api_key, settings.beszamolo_url) == (None, None, None)
    assert settings.provider_secrets() == []


def test_provider_secrets_are_listed_for_the_redactor() -> None:
    assert sorted(provider_settings().provider_secrets()) == sorted(
        PROVIDER_ENVIRONMENT[name]
        for name in ("BESZAMOLO_PASSWORD", "LLM_API_KEY", "SERPAPI_KEY", "GOOGLE_CLIENT_SECRET")
    )


def test_secrets_are_not_shown_in_settings() -> None:
    shown = repr(provider_settings())
    assert PROVIDER_ENVIRONMENT["SERPAPI_KEY"] not in shown
    assert PROVIDER_ENVIRONMENT["LLM_API_KEY"] not in shown


@pytest.mark.parametrize("name", ["BESZAMOLO_URL", "LLM_BASE_URL"])
def test_provider_urls_must_be_http(name: str) -> None:
    with pytest.raises(SettingsError, match=name):
        provider_settings(**{name: "ftp://registry.example"})


def test_missing_settings_are_named_by_their_variables() -> None:
    settings = load_settings(BASE_ENVIRONMENT)
    with pytest.raises(SettingsError, match="GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET"):
        settings.require("google_client_id", "google_client_secret")


def test_factories_build_every_handler_from_full_settings() -> None:
    settings = provider_settings()
    assert isinstance(registry_handler(settings), RegistryHandler)
    assert isinstance(enrich_handler(settings), EnrichHandler)
    assert isinstance(send_handler(settings), SendHandler)
    assert isinstance(sync_handler(settings), SyncHandler)
