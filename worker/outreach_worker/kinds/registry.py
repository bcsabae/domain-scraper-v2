from __future__ import annotations

from typing import Any

from ..handlers import JobControl, JobFailure
from ..models import Job
from ..settings import Settings
from .enricher_context import enricher_of, writable_values
from .provider_table import ProviderTable
from .providers import hu_beszamolo

REGISTRY_PROVIDERS = (hu_beszamolo.PLUGIN,)
RAW_RECORD_KEY = "record"


class RegistryHandler:
    def __init__(self, providers: ProviderTable) -> None:
        self._providers = providers

    def __call__(self, job: Job, control: JobControl) -> dict[str, Any]:
        enricher = enricher_of(job)
        data = self._providers.provider_for(enricher)(job, enricher, control)
        values = writable_values(data.get("values") or {}, enricher.writes)
        if not values:
            raise JobFailure("registry_result_empty", retry=False)
        control.raise_if_cancelled()
        control.rpc(
            "save_registry_result",
            {"p_job_id": str(job.id), "p_worker": control.worker, "p_data": data | {"values": values}},
        )
        return {"source": "registry" if RAW_RECORD_KEY in data else "cache", "fields": sorted(values)}


def registry_handler(settings: Settings) -> RegistryHandler:
    return RegistryHandler(ProviderTable.configured(settings, "registry", REGISTRY_PROVIDERS))
