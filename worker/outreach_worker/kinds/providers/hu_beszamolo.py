from __future__ import annotations

import re
from typing import Any, Literal

import httpx
from pydantic import Field, SecretStr

from ...environment import ServiceUrl
from ...handlers import JobControl, JobFailure
from ...models import ContractModel, Job
from ..enricher_context import Enricher, company_of, provider_config
from ..job_context import optional_context_part
from ..registry_result import RegistryResult
from ..values import has_value, present
from .http_calls import call, json_object, provider_client, status_failure
from .plugin import ProviderPlugin, ProviderSettings

NAME = "hu_beszamolo"
ENRICHER_KIND = "registry"
ENVIRONMENT = {"BESZAMOLO_URL": "url", "BESZAMOLO_USER": "user", "BESZAMOLO_PASSWORD": "password"}
SERVICE = "registry"
COUNTRY = "HU"
SOURCE_URL = "https://e-beszamolo.im.gov.hu"
TIMEOUT_SECONDS = 90
LOOKUP_PATH = "/lookup"
REG_KIND = "reg"
TAX_KIND = "tax"
REGISTRATION_NUMBER_KEY = "RegistrationNumber"
TAX_NUMBER_KEY = "TaxNumber"
COMPANY_NUMBER_KEYS = {REG_KIND: "reg_no", TAX_KIND: "tax_no"}
RECORD_NUMBER_KEYS = {REG_KIND: REGISTRATION_NUMBER_KEY, TAX_KIND: TAX_NUMBER_KEY}
NOT_FOUND_STATUSES = frozenset({404, 422})
_WHOLE_NUMBER = re.compile(r"^-?\d+$")
_NON_DIGITS = re.compile(r"\D")
_SPACES = re.compile(r"[\s\u00a0]")


def basic_credentials(user: str, password: str) -> str:
    return f"{user}:{password}"


class RegistrySettings(ProviderSettings):
    url: ServiceUrl
    user: str
    password: SecretStr

    def masked_values(self) -> list[str]:
        return [*super().masked_values(), basic_credentials(self.user, self.password.get_secret_value())]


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


def number_text(value: Any) -> str | None:
    return str(value).strip() if has_value(value) else None


def lookup_query(kind: str, company: dict[str, Any], tax_digits: int) -> str | None:
    if kind == REG_KIND:
        return number_text(company.get(COMPANY_NUMBER_KEYS[REG_KIND]))
    digits = _NON_DIGITS.sub("", str(company.get(COMPANY_NUMBER_KEYS[TAX_KIND]) or ""))
    return digits[:tax_digits] if len(digits) >= tax_digits else None


def mapped_values(record: dict[str, Any], field_map: dict[str, str]) -> dict[str, Any]:
    return present({field: registry_value(record.get(key)) for key, field in field_map.items()})


def identifier(company: dict[str, Any], record: dict[str, Any], kind: str) -> str | None:
    return number_text(company.get(COMPANY_NUMBER_KEYS[kind])) or number_text(record.get(RECORD_NUMBER_KEYS[kind]))


def cache_keys(company: dict[str, Any], found_by: str) -> dict[str, str]:
    return present({found_by: number_text(company.get(COMPANY_NUMBER_KEYS[found_by]))})


def registry_result(
    company: dict[str, Any], record: dict[str, Any], field_map: dict[str, str], found_by: str | None
) -> RegistryResult:
    identifiers = {COMPANY_NUMBER_KEYS[kind]: identifier(company, record, kind) for kind in COMPANY_NUMBER_KEYS}
    return RegistryResult(
        country=COUNTRY,
        source_url=SOURCE_URL,
        identifiers=present(identifiers),
        values=mapped_values(record, field_map),
        record=None if found_by is None else record,
        cache_keys={} if found_by is None else cache_keys(company, found_by),
    )


class BeszamoloRegistry:
    def __init__(self, base_url: str, user: str, password: str, client: httpx.Client) -> None:
        self._url = f"{base_url}{LOOKUP_PATH}"
        self._auth = (user, password)
        self._client = client

    @classmethod
    def from_settings(cls, settings: RegistrySettings) -> BeszamoloRegistry:
        password = settings.password.get_secret_value()
        return cls(settings.url, settings.user, password, provider_client(TIMEOUT_SECONDS))

    def __call__(self, job: Job, enricher: Enricher, control: JobControl) -> RegistryResult:
        config = provider_config(BeszamoloConfig, enricher)
        company = company_of(job)
        cached = optional_context_part(job, "registry_cache", dict[str, Any], "registry_cache")
        if cached and mapped_values(cached, config.field_map):
            return registry_result(company, cached, config.field_map, None)
        found_by, record = self._lookup(config, company)
        return registry_result(company, record, config.field_map, found_by)

    def _lookup(self, config: BeszamoloConfig, company: dict[str, Any]) -> tuple[str, dict[str, Any]]:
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
                    return kind, record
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


PLUGIN = ProviderPlugin(NAME, ENRICHER_KIND, RegistrySettings, ENVIRONMENT, BeszamoloRegistry.from_settings)
