from __future__ import annotations

from collections.abc import Callable, Mapping
from typing import Any, Protocol

from ..handlers import JobControl
from ..models import Job
from ..settings import Settings, SettingsError
from .enricher_context import Enricher, enricher_of, provider_for
from .providers.masking import SecretMask, masked_failures
from .providers.openai_llm import LlmEnricher
from .providers.serpapi_maps import MapsSearch


class EnrichProvider(Protocol):
    mask: SecretMask

    def __call__(self, job: Job, enricher: Enricher, control: JobControl) -> dict[str, Any]: ...


class EnrichHandler:
    def __init__(self, providers: Mapping[str, EnrichProvider]) -> None:
        self._providers = dict(providers)

    def __call__(self, job: Job, control: JobControl) -> dict[str, Any]:
        enricher = enricher_of(job)
        provider = provider_for(self._providers, enricher)
        with masked_failures(provider.mask.redactor()):
            return provider(job, enricher, control)


ENRICH_PROVIDERS: tuple[tuple[str, tuple[str, ...], Callable[[Settings], EnrichProvider]], ...] = (
    ("openai_compatible_llm", ("llm_base_url", "llm_api_key"), LlmEnricher.from_settings),
    ("serpapi_maps", ("serpapi_key",), MapsSearch.from_settings),
)


def enrich_handler(settings: Settings) -> EnrichHandler:
    providers = {
        name: build(settings)
        for name, fields, build in ENRICH_PROVIDERS
        if any(getattr(settings, field) is not None for field in fields)
    }
    if not providers:
        raise SettingsError("the enrich kind needs LLM_BASE_URL and LLM_API_KEY, or SERPAPI_KEY")
    return EnrichHandler(providers)
