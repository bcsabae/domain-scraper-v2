from __future__ import annotations

import gzip
import json
from datetime import datetime
from pathlib import Path
from typing import Any

from .models import CrawlResult, Page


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
    with gzip.open(path, "wt", encoding="utf-8") as stream:
        for page in result.pages:
            stream.write(json.dumps(_record(page), ensure_ascii=False) + "\n")
    return path.stat().st_size


def load_pages(path: Path) -> CrawlResult:
    with gzip.open(path, "rt", encoding="utf-8") as stream:
        return CrawlResult(pages=[_page(json.loads(line)) for line in stream if line.strip()])
