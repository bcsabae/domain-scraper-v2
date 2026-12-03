from __future__ import annotations

import re
from typing import Any, Literal

import httpx
from pydantic import Field

from ...handlers import JobFailure
from ...models import ContractModel
from ...settings import Settings
from .http_calls import call, json_of, provider_client, status_failure
from .masking import SecretMask

SERVICE = "registry"
COUNTRY = "HU"
SOURCE_URL = "https://e-beszamolo.im.gov.hu"
TIMEOUT_SECONDS = 90
NOT_FOUND_STATUSES = frozenset({404, 422})
_WHOLE_NUMBER = re.compile(r"^-?\d+$")
_NON_DIGITS = re.compile(r"\D")
_SPACES = re.compile(r"[\s\u00a0]")


class BeszamoloConfig(ContractModel):
    lookup_order: list[Literal["reg", "tax"]] = Field(default_factory=lambda: ["reg", "tax"], min_length=1)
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
    if kind == "reg":
        reg_no = str(company.get("reg_no") or "").strip()
        return reg_no or None
    digits = _NON_DIGITS.sub("", str(company.get("tax_no") or ""))
    return digits[:tax_digits] if len(digits) >= tax_digits else None


def mapped_values(found: dict[str, Any], field_map: dict[str, str]) -> dict[str, Any]:
    return {field: registry_value(found[key]) for key, field in field_map.items() if found.get(key) is not None}


def identifier(company: dict[str, Any], found: dict[str, Any], company_key: str, registry_key: str) -> str | None:
    value = company.get(company_key) or found.get(registry_key)
    return str(value).strip() if value else None


def registry_data(company: dict[str, Any], found: dict[str, Any], field_map: dict[str, str]) -> dict[str, Any]:
    data = {
        "country": COUNTRY,
        "source_url": SOURCE_URL,
        "tax_no": identifier(company, found, "tax_no", "TaxNumber"),
        "reg_no": identifier(company, found, "reg_no", "RegistrationNumber"),
        "values": mapped_values(found, field_map),
    }
    return {key: value for key, value in data.items() if value is not None}


class BeszamoloRegistry:
    config_model = BeszamoloConfig

    def __init__(self, base_url: str, user: str, password: str, client: httpx.Client) -> None:
        self._base_url = base_url
        self._auth = (user, password)
        self.mask = SecretMask(password)
        self._client = client

    @classmethod
    def from_settings(cls, settings: Settings) -> BeszamoloRegistry:
        settings.require("beszamolo_url", "beszamolo_user", "beszamolo_password")
        password = settings.beszamolo_password.get_secret_value()
        return cls(settings.beszamolo_url, settings.beszamolo_user, password, provider_client(TIMEOUT_SECONDS))

    def lookup(self, config: BeszamoloConfig, company: dict[str, Any]) -> dict[str, Any]:
        queries = [
            (kind, query)
            for kind in dict.fromkeys(config.lookup_order)
            if (query := lookup_query(kind, company, config.tax_number_digits))
        ]
        if not queries:
            raise JobFailure("registry_identifier_missing", retry=False)
        transient: JobFailure | None = None
        for kind, query in queries:
            response = call(
                self._client, SERVICE, "GET", f"{self._base_url}/lookup", params={kind: query}, auth=self._auth
            )
            if response.status_code == 200:
                found = json_of(response, SERVICE)
                if isinstance(found, dict) and mapped_values(found, config.field_map):
                    return registry_data(company, found, config.field_map)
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
