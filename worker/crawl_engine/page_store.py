from __future__ import annotations

import gzip
import json
from datetime import datetime
from pathlib import Path
from typing import Any

from .models import CrawlResult, Page

MAX_CRAWL_RAW_BYTES = 50 * 1024 * 1024
RAW_FILE_EXPANSION = 4
MAX_RAW_FILE_BYTES = RAW_FILE_EXPANSION * MAX_CRAWL_RAW_BYTES
RAW_FILE_TOO_LARGE = "raw_file_too_large"
PAGE_ENCODING = "utf-8"


class RawFileTooLarge(Exception):
    def __init__(self, limit: int) -> None:
        super().__init__(f"{RAW_FILE_TOO_LARGE}: over {limit} bytes")


def _record(page: Page) -> dict[str, Any]:
    return {
        "url": page.url,
        "depth": page.depth,
        "page_type": page.page_type,
        "fetched_at": page.fetched_at.isoformat(),
        "links": page.links,
        "emails": page.emails,
        "html": page.raw_html,
        "text": page.parsed_text,
    }


def _page(record: dict[str, Any]) -> Page:
    return Page(
        url=record["url"],
        depth=record["depth"],
        page_type=record["page_type"],
        raw_html=record["html"],
        parsed_text=record["text"],
        links=record["links"],
        emails=record["emails"],
        fetched_at=datetime.fromisoformat(record["fetched_at"]),
    )


def write_pages(result: CrawlResult, path: Path) -> int:
    with gzip.open(path, "wt", encoding=PAGE_ENCODING) as stream:
        for page in result.pages:
            stream.write(json.dumps(_record(page), ensure_ascii=False) + "\n")
    return path.stat().st_size


def load_pages(path: Path, max_bytes: int = MAX_RAW_FILE_BYTES) -> CrawlResult:
    pages: list[Page] = []
    remaining = max_bytes
    with gzip.open(path, "rb") as stream:
        while line := stream.readline(remaining + 1):
            remaining -= len(line)
            if remaining < 0:
                raise RawFileTooLarge(max_bytes)
            if line.strip():
                pages.append(_page(json.loads(line.decode(PAGE_ENCODING))))
    return CrawlResult(pages=pages)
