from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Protocol

from pydantic import Field, ValidationError

from ..handlers import JobControl, JobFailure
from ..models import ContractModel, Job
from ..settings import Settings
from .enricher_context import company_of, enricher_of, provider_config, provider_for, writable_values
from .providers.hu_beszamolo import BeszamoloRegistry
from .providers.masking import SecretMask, masked_failures


class RegistryProvider(Protocol):
    config_model: type[ContractModel]
    mask: SecretMask

    def lookup(self, config: Any, company: dict[str, Any]) -> dict[str, Any]: ...


class CachedRegistryData(ContractModel):
    country: str = Field(min_length=2)
    values: dict[str, Any] = Field(min_length=1)


def cached_data(job: Job) -> dict[str, Any] | None:
    cached = job.context.get("registry_cache")
    if not isinstance(cached, dict):
        return None
    try:
        CachedRegistryData.model_validate(cached)
    except ValidationError:
        return None
    return cached


class RegistryHandler:
    def __init__(self, providers: Mapping[str, RegistryProvider]) -> None:
        self._providers = dict(providers)

    def __call__(self, job: Job, control: JobControl) -> dict[str, Any]:
        enricher = enricher_of(job)
        data = cached_data(job)
        source = "cache"
        if data is None:
            provider = provider_for(self._providers, enricher)
            config = provider_config(provider.config_model, enricher)
            with masked_failures(provider.mask.redactor()):
                data = provider.lookup(config, company_of(job))
            source = "registry"
        values = writable_values(data.get("values") or {}, enricher.writes)
        if not values:
            raise JobFailure("registry_result_empty", retry=False)
        control.raise_if_cancelled()
        control.rpc(
            "save_registry_result",
            {"p_job_id": str(job.id), "p_worker": control.worker, "p_data": data | {"values": values}},
        )
        return {"source": source, "fields": sorted(values)}


def registry_handler(settings: Settings) -> RegistryHandler:
    return RegistryHandler({"hu_beszamolo": BeszamoloRegistry.from_settings(settings)})
