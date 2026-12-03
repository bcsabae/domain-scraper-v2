from __future__ import annotations

from collections.abc import Mapping
from typing import Any

_MISSING = object()


def _lookup(value: Any, path: str) -> Any:
    for part in path.split("."):
        if isinstance(value, Mapping) and part in value:
            value = value[part]
        elif isinstance(value, list) and part.isdigit() and int(part) < len(value):
            value = value[int(part)]
        else:
            return _MISSING
    return value


def map_facts(mapping: Mapping[str, str], extracts: Mapping[str, Any]) -> dict[str, Any]:
    facts: dict[str, Any] = {}
    for field_key, path in mapping.items():
        value = _lookup(extracts, path)
        if value is not _MISSING and value is not None:
            facts[field_key] = value
    return facts
