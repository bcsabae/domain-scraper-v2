from __future__ import annotations

import re
from typing import TYPE_CHECKING, Any, Literal

import httpx
from pydantic import Field

from ...handlers import JobControl, JobFailure
from ...models import ContractModel, Job
from ..enricher_context import Enricher, company_of, provider_config
from ..job_context import optional_context_part
from ..values import present
from .http_calls import call, json_object, provider_client, status_failure
from .plugin import ProviderPlugin

if TYPE_CHECKING:
    from ...settings import Settings

NAME = "hu_beszamolo"
ENRICHER_KIND = "registry"
ENVIRONMENT = {
    "BESZAMOLO_URL": "registry_url",
    "BESZAMOLO_USER": "registry_user",
    "BESZAMOLO_PASSWORD": "registry_password",
}
SERVICE = "registry"
COUNTRY = "HU"
SOURCE_URL = "https://e-beszamolo.im.gov.hu"
TIMEOUT_SECONDS = 90
LOOKUP_PATH = "/lookup"
REG_KIND = "reg"
TAX_KIND = "tax"
REGISTRATION_NUMBER_KEY = "RegistrationNumber"
TAX_NUMBER_KEY = "TaxNumber"
NOT_FOUND_STATUSES = frozenset({404, 422})
_WHOLE_NUMBER = re.compile(r"^-?\d+$")
_NON_DIGITS = re.compile(r"\D")
_SPACES = re.compile(r"[\s\u00a0]")


class BeszamoloConfig(ContractModel):
    lookup_order: list[Literal["reg", "tax"]] = Field(default_factory=lambda: [REG_KIND, TAX_KIND], min_length=1)
    tax_number_digits: int = Field(default=8, ge=1)
    field_map: dict[str, str] = Field(min_length=1)


def registry_value(value: Any) -> Any:
    if isinstance(value, str):
        compact = _SPACES.sub("", value)
        if _WHOLE_NUMBER.fullmatch(compact):
            return int(compact)
        return value.strip()
    return value


def lookup_query(kind: str, company: dict[str, Any], tax_digits: int) -> str | None:
    if kind == REG_KIND:
        reg_no = str(company.get("reg_no") or "").strip()
        return reg_no or None
    digits = _NON_DIGITS.sub("", str(company.get("tax_no") or ""))
    return digits[:tax_digits] if len(digits) >= tax_digits else None


def mapped_values(record: dict[str, Any], field_map: dict[str, str]) -> dict[str, Any]:
    return present({field: registry_value(record.get(key)) for key, field in field_map.items()})


def identifier(company: dict[str, Any], record: dict[str, Any], company_key: str, record_key: str) -> str | None:
    value = company.get(company_key) or record.get(record_key)
    return str(value).strip() if value else None


def registry_data(company: dict[str, Any], record: dict[str, Any], field_map: dict[str, str]) -> dict[str, Any]:
    return present(
        {
            "country": COUNTRY,
            "source_url": SOURCE_URL,
            "tax_no": identifier(company, record, "tax_no", TAX_NUMBER_KEY),
            "reg_no": identifier(company, record, "reg_no", REGISTRATION_NUMBER_KEY),
            "values": mapped_values(record, field_map),
        }
    )


class BeszamoloRegistry:
    def __init__(self, base_url: str, user: str, password: str, client: httpx.Client) -> None:
        self._url = f"{base_url}{LOOKUP_PATH}"
        self._auth = (user, password)
        self._client = client

    @classmethod
    def from_settings(cls, settings: Settings) -> BeszamoloRegistry:
        password = settings.registry_password.get_secret_value()
        return cls(settings.registry_url, settings.registry_user, password, provider_client(TIMEOUT_SECONDS))

    def __call__(self, job: Job, enricher: Enricher, control: JobControl) -> dict[str, Any]:
        config = provider_config(BeszamoloConfig, enricher)
        company = company_of(job)
        cached = optional_context_part(job, "registry_cache", dict[str, Any], "registry_cache")
        if cached and mapped_values(cached, config.field_map):
            return registry_data(company, cached, config.field_map)
        record = self._lookup(config, company)
        return registry_data(company, record, config.field_map) | {"record": record}

    def _lookup(self, config: BeszamoloConfig, company: dict[str, Any]) -> dict[str, Any]:
        queries = [
            (kind, query)
            for kind in dict.fromkeys(config.lookup_order)
            if (query := lookup_query(kind, company, config.tax_number_digits))
        ]
        if not queries:
            raise JobFailure("registry_identifier_missing", retry=False)
        transient: JobFailure | None = None
        for kind, query in queries:
            response = call(self._client, SERVICE, "GET", self._url, params={kind: query}, auth=self._auth)
            if response.status_code == 200:
                record = json_object(response, SERVICE)
                if mapped_values(record, config.field_map):
                    return record
                continue
            if response.status_code in NOT_FOUND_STATUSES:
                continue
            failure = status_failure(SERVICE, response.status_code)
            if not failure.retry:
                raise failure
            transient = failure
        if transient is not None:
            raise transient
        raise JobFailure("registry_result_empty", retry=False)


PLUGIN = ProviderPlugin(NAME, ENRICHER_KIND, ENVIRONMENT, BeszamoloRegistry.from_settings)
