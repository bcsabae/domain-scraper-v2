from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from .values import present

REGISTRY_SOURCE = "registry"
CACHE_SOURCE = "cache"


@dataclass(frozen=True)
class RegistryResult:
    country: str
    source_url: str | None
    identifiers: dict[str, str]
    values: dict[str, Any]
    record: dict[str, Any] | None = None
    cache_keys: dict[str, str] = field(default_factory=dict)

    @property
    def source(self) -> str:
        return CACHE_SOURCE if self.record is None else REGISTRY_SOURCE

    def save_data(self, values: dict[str, Any]) -> dict[str, Any]:
        data = present({"country": self.country, "source_url": self.source_url, **self.identifiers}) | {
            "values": values
        }
        if self.record is None:
            return data
        return data | {"record": self.record, "cache_keys": self.cache_keys}
