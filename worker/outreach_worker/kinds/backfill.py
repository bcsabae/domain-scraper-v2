from __future__ import annotations

from typing import Any

from intel_framework import ConfigError, evaluate_signals, parse_signals

from ..handlers import JobControl, JobFailure
from ..models import Job
from .job_context import context_part
from .stored_crawl import CrawlRunRef, stored_crawl


def backfill(job: Job, control: JobControl) -> dict[str, Any]:
    signal = context_part(job, "signal", dict[str, Any], "signal")
    crawl_run = context_part(job, "crawl_run", CrawlRunRef, "crawl_run")
    try:
        [parsed] = parse_signals([signal])
    except ConfigError as error:
        raise JobFailure(f"invalid_signal: {error}", retry=False) from None
    crawl = stored_crawl(control, crawl_run)
    control.raise_if_cancelled()
    return {"matched": evaluate_signals(crawl, [parsed])[parsed.name]}
