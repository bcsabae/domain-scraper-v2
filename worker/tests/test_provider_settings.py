from __future__ import annotations

import base64
import json
import subprocess
import sys
from pathlib import Path
from urllib.parse import quote, quote_plus

import pytest

from outreach_worker.environment import SettingsError, secret_values
from outreach_worker.kinds.enrich import EnrichHandler, enrich_handler
from outreach_worker.kinds.gmail_send import SendHandler, send_handler
from outreach_worker.kinds.gmail_sync import SyncHandler, sync_handler
from outreach_worker.kinds.providers import anthropic_claude, gmail, hu_beszamolo, openai_llm, serpapi_maps
from outreach_worker.kinds.registry import RegistryHandler, registry_handler
from outreach_worker.redaction import MASK, Redactor
from outreach_worker.settings import ENVIRONMENT_FIELDS, Settings, load_settings
from tests.provider_fakes import BASE_ENVIRONMENT, PROVIDER_ENVIRONMENT, provider_setup

SECRET = 'p@ss word/+&="x"'
WORKER_ROOT = Path(__file__).resolve().parents[1]
PLUGINS = (hu_beszamolo.PLUGIN, anthropic_claude.PLUGIN, openai_llm.PLUGIN, serpapi_maps.PLUGIN, gmail.PLUGIN)


def test_redactor_masks_raw_url_quoted_and_json_escaped_forms() -> None:
    redactor = Redactor()
    redactor.add(SECRET, None, "")
    text = f"{SECRET} {quote(SECRET, safe='')} {quote(SECRET)} {quote_plus(SECRET)} {json.dumps(SECRET)}"
    assert redactor.redact(text) == f'{MASK} {MASK} {MASK} {MASK} "{MASK}"'


def test_redactor_masks_base64_forms() -> None:
    redactor = Redactor()
    redactor.add(SECRET)
    encoded = SECRET.encode()
    text = f"{base64.b64encode(encoded).decode()} {base64.urlsafe_b64encode(encoded).decode().rstrip('=')}"
    assert redactor.redact(text) == f"{MASK} {MASK}"


def test_redactor_keeps_only_the_most_recent_added_values() -> None:
    redactor = Redactor(max_values=2)
    redactor.pin("pinned-secret")
    redactor.add("first-secret", "second-secret", "third-secret")
    text = "pinned-secret first-secret second-secret third-secret"
    assert redactor.redact(text) == f"{MASK} first-secret {MASK} {MASK}"


def test_redactor_slots_replace_their_previous_values() -> None:
    redactor = Redactor()
    redactor.replace("mailbox", "old-token")
    redactor.replace("mailbox", "new-token")
    redactor.replace("other", "other-token")
    assert redactor.redact("old-token new-token other-token") == f"old-token {MASK} {MASK}"


@pytest.mark.parametrize(
    ("variable", "plugin"), [("LLM_BASE_URL", openai_llm.PLUGIN), ("BESZAMOLO_URL", hu_beszamolo.PLUGIN)]
)
def test_provider_urls_must_be_https_outside_local_hosts(variable: str, plugin) -> None:
    with pytest.raises(SettingsError, match=f"{variable}: Value error, must be https"):
        plugin.optional(provider_setup(**{variable: "http://provider.example.com"}))
    assert plugin.optional(provider_setup(**{variable: "http://registry:5000"})) is not None


def test_core_settings_hold_only_worker_and_supabase_values() -> None:
    settings = load_settings(BASE_ENVIRONMENT | PROVIDER_ENVIRONMENT)
    assert sorted(secret_values(settings)) == sorted(
        [BASE_ENVIRONMENT["SUPABASE_PUBLISHABLE_KEY"], BASE_ENVIRONMENT["WORKER_PASSWORD"]]
    )
    provider_variables = {name for plugin in PLUGINS for name in plugin.environment}
    assert not provider_variables & set(ENVIRONMENT_FIELDS)
    assert not {field for plugin in PLUGINS for field in plugin.environment.values()} & set(Settings.model_fields)


def test_core_settings_do_not_import_the_provider_plugins() -> None:
    probe = "import sys, outreach_worker.settings; print('outreach_worker.kinds' in sys.modules)"
    answer = subprocess.run([sys.executable, "-c", probe], capture_output=True, text=True, check=True, cwd=WORKER_ROOT)
    assert answer.stdout.strip() == "False"


def test_built_providers_register_their_secrets_with_the_redactor() -> None:
    setup = provider_setup()
    registry_handler(setup)
    enrich_handler(setup)
    send_handler(setup)
    for name in ("BESZAMOLO_PASSWORD", "ANTHROPIC_API_KEY", "LLM_API_KEY", "SERPAPI_KEY", "GOOGLE_CLIENT_SECRET"):
        assert setup.redactor.redact(f"x {PROVIDER_ENVIRONMENT[name]} y") == f"x {MASK} y"
    assert setup.redactor.redact(PROVIDER_ENVIRONMENT["BESZAMOLO_USER"]) == PROVIDER_ENVIRONMENT["BESZAMOLO_USER"]


def test_unbuilt_providers_register_nothing() -> None:
    setup = provider_setup()
    registry_handler(setup)
    assert setup.redactor.redact(PROVIDER_ENVIRONMENT["SERPAPI_KEY"]) == PROVIDER_ENVIRONMENT["SERPAPI_KEY"]


def test_secrets_are_not_shown_in_provider_settings() -> None:
    shown = "".join(
        repr(plugin.settings_from(PROVIDER_ENVIRONMENT))
        for plugin in (serpapi_maps.PLUGIN, openai_llm.PLUGIN, anthropic_claude.PLUGIN)
    )
    assert PROVIDER_ENVIRONMENT["SERPAPI_KEY"] not in shown
    assert PROVIDER_ENVIRONMENT["LLM_API_KEY"] not in shown
    assert PROVIDER_ENVIRONMENT["ANTHROPIC_API_KEY"] not in shown


def test_a_provider_without_any_variable_is_not_configured() -> None:
    assert hu_beszamolo.PLUGIN.settings_from(BASE_ENVIRONMENT) is None


@pytest.mark.parametrize(
    ("plugin", "name"), [(hu_beszamolo.PLUGIN, "BESZAMOLO_URL"), (openai_llm.PLUGIN, "LLM_BASE_URL")]
)
def test_provider_urls_must_be_http(plugin, name: str) -> None:
    with pytest.raises(SettingsError, match=name):
        plugin.settings_from(PROVIDER_ENVIRONMENT | {name: "ftp://registry.example"})


def test_partly_configured_providers_name_the_missing_variables() -> None:
    with pytest.raises(SettingsError, match="gmail provider: GOOGLE_CLIENT_SECRET"):
        gmail.PLUGIN.settings_from({"GOOGLE_CLIENT_ID": PROVIDER_ENVIRONMENT["GOOGLE_CLIENT_ID"]})


def test_a_required_provider_without_settings_names_all_its_variables() -> None:
    with pytest.raises(SettingsError, match="GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET"):
        send_handler(provider_setup(GOOGLE_CLIENT_ID="", GOOGLE_CLIENT_SECRET=""))


def test_factories_build_every_handler_from_full_settings() -> None:
    setup = provider_setup()
    assert isinstance(registry_handler(setup), RegistryHandler)
    assert isinstance(enrich_handler(setup), EnrichHandler)
    assert isinstance(send_handler(setup), SendHandler)
    assert isinstance(sync_handler(setup), SyncHandler)
