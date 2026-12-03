from __future__ import annotations

from pathlib import Path
from typing import Any

from intel_framework import ConfigError, CrawlResult, evaluate_signals, load_pages, parse_signals
from intel_framework.storage import RAW_FILE_NAME

from ..client import CRAWL_BUCKET
from ..errors import NotFound
from ..handlers import JobControl, JobFailure
from ..models import Job


def backfill_signal(job: Job) -> dict[str, Any]:
    signal = job.context.get("signal")
    if not isinstance(signal, dict):
        raise JobFailure("signal_not_found", retry=False)
    return signal


def backfill_raw_path(job: Job) -> str:
    crawl_run = job.context.get("crawl_run")
    if not isinstance(crawl_run, dict):
        raise JobFailure("crawl_run_not_found", retry=False)
    raw_path = crawl_run.get("raw_path")
    if not isinstance(raw_path, str) or not raw_path:
        raise JobFailure(f"crawl_run_without_raw_file: {crawl_run.get('id')}", retry=False)
    return raw_path


def downloaded_pages(control: JobControl, raw_path: str) -> Path:
    try:
        data = control.download(CRAWL_BUCKET, raw_path)
    except NotFound:
        raise JobFailure(f"raw_file_not_found: {raw_path}", retry=False) from None
    local_path = control.work_dir / RAW_FILE_NAME
    local_path.write_bytes(data)
    return local_path


def stored_crawl(local_path: Path, raw_path: str) -> CrawlResult:
    try:
        return load_pages(local_path)
    except (OSError, EOFError, ValueError, KeyError):
        raise JobFailure(f"raw_file_unreadable: {raw_path}", retry=False) from None


def backfill(job: Job, control: JobControl) -> dict[str, Any]:
    signal = backfill_signal(job)
    raw_path = backfill_raw_path(job)
    try:
        [parsed] = parse_signals([signal])
    except ConfigError as error:
        raise JobFailure(f"invalid_signal: {error}", retry=False) from None
    crawl = stored_crawl(downloaded_pages(control, raw_path), raw_path)
    control.raise_if_cancelled()
    return {"matched": evaluate_signals(crawl, [parsed])[parsed.name]}
