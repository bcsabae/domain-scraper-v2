from __future__ import annotations

from collections.abc import Iterable, Mapping
from pathlib import Path
from typing import Any

from intel_framework import (
    BROWSER_START_SECONDS,
    CrawlOutcome,
    CrawlTarget,
    EngineConfig,
    NetworkPolicy,
    parse_signals,
    resolve_config,
    run_crawl_isolated,
)
from scrapers.registry import CHECKS, DEFAULT_CHECKS


def resolve_job_config(context_config: Mapping[str, Any], secrets: Mapping[str, str]) -> EngineConfig:
    return resolve_config(
        context_config.get("default") or {},
        context_config.get("profile") or {},
        secrets,
        CHECKS,
        DEFAULT_CHECKS,
    )


def run_crawl_job(
    url: str,
    context_config: Mapping[str, Any],
    secrets: Mapping[str, str],
    signals: Iterable[Mapping[str, Any]],
    output_dir: Path,
    object_prefix: str,
    policy: NetworkPolicy | None = None,
    browser_start_seconds: float = BROWSER_START_SECONDS,
) -> CrawlOutcome:
    config = resolve_job_config(context_config, secrets)
    target = CrawlTarget(url=url, output_dir=output_dir, object_prefix=object_prefix)
    return run_crawl_isolated(
        target, config, parse_signals(signals), CHECKS, policy or NetworkPolicy(), browser_start_seconds
    )
