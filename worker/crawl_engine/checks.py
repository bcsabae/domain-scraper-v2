from __future__ import annotations

import logging
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from functools import partial
from typing import Any

from .config import EngineConfig
from .models import CrawlResult

logger = logging.getLogger(__name__)

Extract = Callable[[CrawlResult, EngineConfig], Any]


@dataclass(frozen=True)
class Check:
    extract_keys: tuple[str, ...]
    extract: Callable[[CrawlResult, EngineConfig], Mapping[str, Any]]


CheckRegistry = Mapping[str, Check]


def _keyed(key: str, extract: Extract, crawl: CrawlResult, config: EngineConfig) -> dict[str, Any]:
    return {key: extract(crawl, config)}


def single_extract(key: str, extract: Extract) -> Check:
    return Check(extract_keys=(key,), extract=partial(_keyed, key, extract))


def merge_registries(*registries: CheckRegistry) -> dict[str, Check]:
    merged: dict[str, Check] = {}
    for registry in registries:
        for name, check in registry.items():
            if name in merged:
                raise ValueError(f"check {name!r} is registered twice")
            merged[name] = check
    keys = [key for check in merged.values() for key in check.extract_keys]
    duplicates = sorted({key for key in keys if keys.count(key) > 1})
    if duplicates:
        raise ValueError(f"extract keys declared twice: {', '.join(duplicates)}")
    return merged


def run_checks(
    registry: CheckRegistry, crawl: CrawlResult, config: EngineConfig
) -> tuple[dict[str, Any], dict[str, str]]:
    enabled = set(config.enabled_checks())
    extracts: dict[str, Any] = {}
    errors: dict[str, str] = {}
    for name, check in registry.items():
        if name not in enabled:
            continue
        try:
            values = check.extract(crawl, config)
        except Exception as exc:
            logger.error("Check '%s' failed: %s", name, exc)
            errors.update(dict.fromkeys(check.extract_keys, str(exc)))
            continue
        extracts.update({key: values[key] for key in check.extract_keys if values.get(key) is not None})
    return extracts, errors
