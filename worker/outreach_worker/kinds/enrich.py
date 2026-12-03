from __future__ import annotations

from typing import Any, Protocol

from ..handlers import JobControl
from ..models import Job
from .enricher_context import Enricher, enricher_of
from .kind_setup import KindSetup
from .provider_table import ProviderTable
from .providers import openai_llm, serpapi_maps

ENRICH_PROVIDERS = (openai_llm.PLUGIN, serpapi_maps.PLUGIN)


class EnrichProvider(Protocol):
    def __call__(self, job: Job, enricher: Enricher, control: JobControl) -> dict[str, Any]: ...


class EnrichHandler:
    def __init__(self, providers: ProviderTable[EnrichProvider]) -> None:
        self._providers = providers

    def __call__(self, job: Job, control: JobControl) -> dict[str, Any]:
        enricher = enricher_of(job)
        return self._providers.provider_for(enricher)(job, enricher, control)


def enrich_handler(setup: KindSetup) -> EnrichHandler:
    return EnrichHandler(ProviderTable.configured(setup, "enrich", ENRICH_PROVIDERS))
