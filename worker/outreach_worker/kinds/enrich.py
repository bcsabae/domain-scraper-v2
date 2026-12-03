from __future__ import annotations

from typing import Any

from ..handlers import JobControl
from ..models import Job
from ..settings import Settings
from .enricher_context import enricher_of
from .provider_table import ProviderTable
from .providers import openai_llm, serpapi_maps

ENRICH_PROVIDERS = (openai_llm.PLUGIN, serpapi_maps.PLUGIN)


class EnrichHandler:
    def __init__(self, providers: ProviderTable) -> None:
        self._providers = providers

    def __call__(self, job: Job, control: JobControl) -> dict[str, Any]:
        enricher = enricher_of(job)
        return self._providers.provider_for(enricher)(job, enricher, control)


def enrich_handler(settings: Settings) -> EnrichHandler:
    return EnrichHandler(ProviderTable.configured(settings, "enrich", ENRICH_PROVIDERS))
