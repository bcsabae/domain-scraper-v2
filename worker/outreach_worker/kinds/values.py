from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Any


def has_value(value: Any) -> bool:
    if value is None:
        return False
    return not (isinstance(value, str) and not value.strip())


def present(values: Mapping[str, Any], kept_even_if_empty: Iterable[str] = ()) -> dict[str, Any]:
    kept = frozenset(kept_even_if_empty)
    return {key: value for key, value in values.items() if key in kept or has_value(value)}
