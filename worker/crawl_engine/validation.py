from __future__ import annotations

from collections.abc import Mapping

from pydantic import ValidationError

LOCATION_SEPARATOR = "."
ITEM_SEPARATOR = "; "


def _location(parts: tuple[int | str, ...], names: Mapping[str, str]) -> str:
    labels = [str(part) for part in parts]
    if labels:
        labels[0] = names.get(labels[0], labels[0])
    return LOCATION_SEPARATOR.join(labels)


def validation_summary(error: ValidationError, names: Mapping[str, str] | None = None) -> str:
    items = []
    for item in error.errors(include_input=False, include_url=False):
        location = _location(item["loc"], names or {})
        items.append(f"{location}: {item['msg']}" if location else item["msg"])
    return ITEM_SEPARATOR.join(items)
