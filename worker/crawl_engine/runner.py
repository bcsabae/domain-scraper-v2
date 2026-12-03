from __future__ import annotations

import logging
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from net_guard.network import NetworkPolicy

from . import __version__
from .checks import CheckRegistry, run_checks
from .config import EngineConfig
from .crawler import CrawlReport, crawl
from .facts import map_facts
from .fetching import BROWSER_START_SECONDS, browser_deadline_seconds
from .isolation import Cancelled, ChildLogging, IsolationCancelled, IsolationFailure, IsolationTimeout, run_isolated
from .outcome import CrawlOutcome, CrawlStats
from .page_store import write_pages
from .screenshots import ScreenshotReport, take_screenshots
from .signals import Signal, blocking_signals, evaluate_signals
from .storage import RAW_FILE_NAME, object_name, validate_object_prefix

logger = logging.getLogger(__name__)

RUN_DEADLINE_OVERHEAD_SECONDS = 90
RUN_DEADLINE_EXCEEDED = "run_deadline_exceeded"
JOB_CANCELLED = "job_cancelled"


def run_deadline_seconds(config: EngineConfig, browser_start_seconds: float = BROWSER_START_SECONDS) -> float:
    cfg = config.crawl
    if cfg.run_deadline_seconds is not None:
        return float(cfg.run_deadline_seconds)
    browser_deadline = browser_deadline_seconds(cfg, browser_start_seconds)
    per_page = browser_deadline + max(cfg.request_delay_ms) / 1000
    screenshots = len(set(cfg.screenshots)) * browser_deadline
    return cfg.max_pages * per_page + screenshots + RUN_DEADLINE_OVERHEAD_SECONDS


def recorded_config(config: EngineConfig, signals: Sequence[Signal]) -> dict[str, Any]:
    return {
        "engine": config.redacted(),
        "signals": [signal.model_dump(mode="json") for signal in signals],
        "worker_version": __version__,
    }


def _status(page_count: int, blockers: list[str]) -> tuple[str, str | None]:
    if blockers:
        return "failed", f"blocked_by_signal: {', '.join(blockers)}"
    return ("done", None) if page_count else ("empty", None)


def _stats(report: CrawlReport, check_errors: dict[str, str], shots: ScreenshotReport) -> CrawlStats:
    pages = report.result.pages
    return CrawlStats(
        pages=len(pages),
        page_types=dict(Counter(page.page_type for page in pages)),
        failed_pages=report.failed_pages,
        skipped_pages=report.skipped_pages,
        skipped_candidates=report.skipped_candidates,
        check_errors=check_errors,
        screenshot_errors=shots.errors,
        screenshots_missing=shots.missing,
    )


@dataclass(frozen=True)
class CrawlTarget:
    url: str
    output_dir: Path
    object_prefix: str


def run_crawl(
    target: CrawlTarget,
    config: EngineConfig,
    signals: Sequence[Signal],
    checks: CheckRegistry,
    policy: NetworkPolicy,
    browser_start_seconds: float = BROWSER_START_SECONDS,
) -> CrawlOutcome:
    started_at = datetime.now(UTC)
    validate_object_prefix(target.object_prefix)
    target.output_dir.mkdir(parents=True, exist_ok=True)
    report = crawl(target.url, config, policy, browser_start_seconds)
    raw_bytes = write_pages(report.result, target.output_dir / RAW_FILE_NAME)
    shots = take_screenshots(
        report.result, config.crawl, policy, target.output_dir, target.object_prefix, browser_start_seconds
    )
    signal_values = evaluate_signals(report.result, signals)
    extracts, check_errors = run_checks(checks, report.result, config)
    status, error = _status(len(report.result.pages), blocking_signals(signals, signal_values))
    return CrawlOutcome(
        status=status,
        error=error,
        signals=signal_values,
        facts=map_facts(config.facts, extracts),
        extracts=extracts,
        stats=_stats(report, check_errors, shots),
        config=recorded_config(config, signals),
        raw_path=object_name(target.object_prefix, RAW_FILE_NAME),
        raw_bytes=raw_bytes,
        screenshots=shots.screenshots,
        started_at=started_at,
        finished_at=datetime.now(UTC),
        output_dir=target.output_dir,
    )


def run_crawl_isolated(
    target: CrawlTarget,
    config: EngineConfig,
    signals: Sequence[Signal],
    checks: CheckRegistry,
    policy: NetworkPolicy,
    browser_start_seconds: float = BROWSER_START_SECONDS,
    cancelled: Cancelled | None = None,
) -> CrawlOutcome:
    started_at = datetime.now(UTC)
    validate_object_prefix(target.object_prefix)
    try:
        return run_isolated(
            run_crawl,
            (target, config, list(signals), dict(checks), policy, browser_start_seconds),
            run_deadline_seconds(config, browser_start_seconds),
            cancelled,
            ChildLogging.inherited().with_context(target.object_prefix),
        )
    except IsolationCancelled:
        logger.info("crawl of %s cancelled, killed", target.url)
        error = JOB_CANCELLED
    except IsolationTimeout:
        logger.warning("crawl of %s exceeded its run deadline, killed", target.url)
        error = RUN_DEADLINE_EXCEEDED
    except IsolationFailure as exc:
        logger.error("crawl of %s crashed: %s", target.url, exc)
        error = f"run_crashed: {exc}"
    return CrawlOutcome(
        status="failed",
        error=error,
        config=recorded_config(config, signals),
        started_at=started_at,
        finished_at=datetime.now(UTC),
        output_dir=target.output_dir,
    )
