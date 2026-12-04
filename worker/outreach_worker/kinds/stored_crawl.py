from __future__ import annotations

from pathlib import Path
from typing import Any

from crawl_engine import CrawlResult, RawFileTooLarge, load_pages
from crawl_engine.storage import RAW_FILE_NAME

from ..client import CRAWL_BUCKET
from ..errors import NotFound
from ..handlers import JobControl, JobFailure
from ..models import ContractModel


class Screenshot(ContractModel):
    kind: str
    path: str


class CrawlRunRef(ContractModel):
    id: str | None = None
    raw_path: str | None = None
    extracts: dict[str, Any] | None = None
    screenshots: list[Screenshot] | None = None


def raw_path_of(crawl_run: CrawlRunRef) -> str:
    if not crawl_run.raw_path:
        raise JobFailure(f"crawl_run_without_raw_file: {crawl_run.id}", retry=False)
    return crawl_run.raw_path


def stored_object(control: JobControl, path: str, missing_reason: str) -> bytes:
    try:
        return control.download(CRAWL_BUCKET, path)
    except NotFound:
        raise JobFailure(f"{missing_reason}: {path}", retry=False) from None


def downloaded_pages(control: JobControl, raw_path: str) -> Path:
    data = stored_object(control, raw_path, "raw_file_not_found")
    local_path = control.work_dir / RAW_FILE_NAME
    local_path.write_bytes(data)
    return local_path


def stored_crawl(control: JobControl, crawl_run: CrawlRunRef) -> CrawlResult:
    raw_path = raw_path_of(crawl_run)
    local_path = downloaded_pages(control, raw_path)
    try:
        return load_pages(local_path)
    except RawFileTooLarge as error:
        raise JobFailure(str(error), retry=False) from None
    except (OSError, EOFError, ValueError, KeyError):
        raise JobFailure(f"raw_file_unreadable: {raw_path}", retry=False) from None
