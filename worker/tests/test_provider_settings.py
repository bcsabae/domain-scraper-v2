from __future__ import annotations

import json
from urllib.parse import quote, quote_plus

import pytest

from outreach_worker.kinds.enrich import EnrichHandler, enrich_handler
from outreach_worker.kinds.gmail_send import SendHandler, send_handler
from outreach_worker.kinds.gmail_sync import SyncHandler, sync_handler
from outreach_worker.kinds.providers import gmail, hu_beszamolo, openai_llm, serpapi_maps
from outreach_worker.kinds.registry import RegistryHandler, registry_handler
from outreach_worker.redaction import MASK, Redactor
from outreach_worker.settings import ENVIRONMENT_FIELDS, SettingsError, environment_fields, load_settings
from tests.provider_fakes import BASE_ENVIRONMENT, PROVIDER_ENVIRONMENT, provider_settings

SECRET = 'p@ss word/+&="x"'


def test_redactor_masks_raw_url_quoted_and_json_escaped_forms() -> None:
    redactor = Redactor()
    redactor.add(SECRET, None, "")
    text = f"{SECRET} {quote(SECRET, safe='')} {quote(SECRET)} {quote_plus(SECRET)} {json.dumps(SECRET)}"
    assert redactor.redact(text) == f'{MASK} {MASK} {MASK} {MASK} "{MASK}"'


def test_worker_without_provider_settings_still_loads() -> None:
    settings = load_settings(BASE_ENVIRONMENT)
    assert (settings.serpapi_key, settings.llm_api_key, settings.registry_url) == (None, None, None)
    assert sorted(settings.provider_secrets()) == sorted(
        [BASE_ENVIRONMENT["SUPABASE_PUBLISHABLE_KEY"], BASE_ENVIRONMENT["WORKER_PASSWORD"]]
    )


def test_every_secret_setting_is_listed_for_the_redactor() -> None:
    secrets = set(provider_settings().provider_secrets())
    provider_names = ("BESZAMOLO_PASSWORD", "LLM_API_KEY", "SERPAPI_KEY", "GOOGLE_CLIENT_SECRET")
    assert {PROVIDER_ENVIRONMENT[name] for name in provider_names} <= secrets
    assert PROVIDER_ENVIRONMENT["BESZAMOLO_USER"] not in secrets


def test_provider_variables_are_declared_by_their_provider_modules() -> None:
    assert environment_fields() == ENVIRONMENT_FIELDS | hu_beszamolo.ENVIRONMENT | openai_llm.ENVIRONMENT | (
        serpapi_maps.ENVIRONMENT | gmail.ENVIRONMENT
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
