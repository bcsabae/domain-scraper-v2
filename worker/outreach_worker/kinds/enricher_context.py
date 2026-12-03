from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from pydantic import BaseModel, Field, ValidationError

from ..handlers import JobFailure
from ..models import ContractModel, Job
from .job_context import context_part, optional_context_part
from .values import present


class Enricher(ContractModel):
    id: str
    kind: str
    config: dict[str, Any] = Field(default_factory=dict)
    writes: list[str] = Field(default_factory=list)

    @property
    def provider(self) -> str:
        return str(self.config.get("provider") or "")


def enricher_of(job: Job) -> Enricher:
    return context_part(job, "enricher", Enricher, "enricher")


def company_of(job: Job) -> dict[str, Any]:
    return optional_context_part(job, "company", dict[str, Any], "company") or {}


def provider_config[ConfigModel: BaseModel](model: type[ConfigModel], enricher: Enricher) -> ConfigModel:
    try:
        return model.model_validate(enricher.config)
    except ValidationError as error:
        fields = sorted({str(item["loc"][0]) for item in error.errors() if item["loc"]})
        raise JobFailure(f"invalid_enricher_config: {', '.join(fields) or 'config'}", retry=False) from None


def writable_values(values: Mapping[str, Any], writes: list[str]) -> dict[str, Any]:
    return present({key: value for key, value in values.items() if key in writes})
