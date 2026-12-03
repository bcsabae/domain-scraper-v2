from __future__ import annotations

from typing import Any, Protocol

from ..handlers import JobControl, JobFailure
from ..models import Job
from .enricher_context import Enricher, enricher_of, writable_values
from .kind_setup import KindSetup
from .provider_table import ProviderTable
from .providers import hu_beszamolo
from .registry_result import RegistryResult

REGISTRY_PROVIDERS = (hu_beszamolo.PLUGIN,)


class RegistryProvider(Protocol):
    def __call__(self, job: Job, enricher: Enricher, control: JobControl) -> RegistryResult: ...


class RegistryHandler:
    def __init__(self, providers: ProviderTable[RegistryProvider]) -> None:
        self._providers = providers

    def __call__(self, job: Job, control: JobControl) -> dict[str, Any]:
        enricher = enricher_of(job)
        found = self._providers.provider_for(enricher)(job, enricher, control)
        values = writable_values(found.values, enricher.writes)
        if not values:
            raise JobFailure("registry_result_empty", retry=False)
        control.raise_if_cancelled()
        control.rpc(
            "save_registry_result",
            {"p_job_id": str(job.id), "p_worker": control.worker, "p_data": found.save_data(values)},
        )
        return {"source": found.source, "fields": sorted(values)}


def registry_handler(setup: KindSetup) -> RegistryHandler:
    return RegistryHandler(ProviderTable.configured(setup, "registry", REGISTRY_PROVIDERS))
