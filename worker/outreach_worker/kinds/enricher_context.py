from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from pydantic import BaseModel, Field, ValidationError

from ..handlers import JobFailure
from ..models import ContractModel, Job


class Enricher(ContractModel):
    id: str
    kind: str
    config: dict[str, Any] = Field(default_factory=dict)
    writes: list[str] = Field(default_factory=list)

    @property
    def provider(self) -> str:
        return str(self.config.get("provider") or "")


def enricher_of(job: Job) -> Enricher:
    if not job.context.get("enricher"):
        raise JobFailure("enricher_not_found", retry=False)
    try:
        return Enricher.model_validate(job.context["enricher"])
    except ValidationError as error:
        raise JobFailure(f"invalid_enricher_context: {error.error_count()} errors", retry=False) from None


def company_of(job: Job) -> dict[str, Any]:
    company = job.context.get("company")
    return company if isinstance(company, dict) else {}


def provider_for[Provider](providers: Mapping[str, Provider], enricher: Enricher) -> Provider:
    if enricher.provider not in providers:
        raise JobFailure(f"provider_not_configured: {enricher.provider or 'none'}", retry=False)
    return providers[enricher.provider]


def provider_config[ConfigModel: BaseModel](model: type[ConfigModel], enricher: Enricher) -> ConfigModel:
    try:
        return model.model_validate(enricher.config)
    except ValidationError as error:
        fields = sorted({str(item["loc"][0]) for item in error.errors() if item["loc"]})
        raise JobFailure(f"invalid_enricher_config: {', '.join(fields) or 'config'}", retry=False) from None


def has_value(value: Any) -> bool:
    if value is None:
        return False
    return not (isinstance(value, str) and not value.strip())


def writable_values(values: Mapping[str, Any], writes: list[str]) -> dict[str, Any]:
    return {key: value for key, value in values.items() if key in writes and has_value(value)}
