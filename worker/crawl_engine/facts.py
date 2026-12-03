from __future__ import annotations

from collections.abc import Mapping
from typing import Any

PATH_SEPARATOR = "."
_MISSING = object()


def _matching_keys(path: str, extracts: Mapping[str, Any]) -> list[str]:
    matching = [key for key in extracts if path == key or path.startswith(key + PATH_SEPARATOR)]
    return sorted(matching, key=len, reverse=True)


def _descend(value: Any, parts: list[str]) -> Any:
    for part in parts:
        if isinstance(value, Mapping) and part in value:
            value = value[part]
        elif isinstance(value, list) and part.isdigit() and int(part) < len(value):
            value = value[int(part)]
        else:
            return _MISSING
    return value


def _lookup(extracts: Mapping[str, Any], path: str) -> Any:
    for key in _matching_keys(path, extracts):
        rest = path.removeprefix(key).removeprefix(PATH_SEPARATOR)
        value = _descend(extracts[key], rest.split(PATH_SEPARATOR) if rest else [])
        if value is not _MISSING:
            return value
    return _MISSING


def map_facts(mapping: Mapping[str, str], extracts: Mapping[str, Any]) -> dict[str, Any]:
    facts: dict[str, Any] = {}
    for field_key, path in mapping.items():
        value = _lookup(extracts, path)
        if value is not _MISSING and value is not None:
            facts[field_key] = value
    return facts
