from __future__ import annotations

import json
import re
from collections.abc import Mapping
from typing import Any

from ..handlers import JobControl, JobFailure
from ..models import Job
from .backfill import downloaded_pages, stored_crawl
from .enricher_context import company_of

ALL_URLS = "all_urls"
URL_SEPARATOR = ","
_PLACEHOLDER = re.compile(r"\{\{\s*([A-Za-z0-9_]+)\s*\}\}")


def as_text(value: Any) -> str:
    if isinstance(value, str):
        return value
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def crawl_run_of(job: Job) -> dict[str, Any] | None:
    crawl_run = job.context.get("crawl_run")
    return crawl_run if isinstance(crawl_run, dict) else None


def require_crawl_run(job: Job, name: str) -> dict[str, Any]:
    crawl_run = crawl_run_of(job)
    if crawl_run is None:
        raise JobFailure(f"crawl_run_required: {name}", retry=False)
    return crawl_run


def crawled_urls(job: Job, control: JobControl) -> str:
    crawl_run = require_crawl_run(job, ALL_URLS)
    raw_path = crawl_run.get("raw_path")
    if not isinstance(raw_path, str) or not raw_path:
        raise JobFailure(f"crawl_run_without_raw_file: {crawl_run.get('id')}", retry=False)
    crawl = stored_crawl(downloaded_pages(control, raw_path), raw_path)
    return URL_SEPARATOR.join(page.url for page in crawl.pages)


def named_input(job: Job, name: str) -> str:
    crawl_run = crawl_run_of(job)
    extracts = (crawl_run or {}).get("extracts") or {}
    if name in extracts:
        return as_text(extracts[name])
    company = company_of(job)
    if name in company:
        return as_text(company[name])
    require_crawl_run(job, name)
    return ""


def prompt_inputs(names: list[str], job: Job, control: JobControl) -> dict[str, str]:
    return {name: crawled_urls(job, control) if name == ALL_URLS else named_input(job, name) for name in names}


def filled_template(template: str, values: Mapping[str, str]) -> str:
    missing = sorted({name for name in _PLACEHOLDER.findall(template) if name not in values})
    if missing:
        raise JobFailure(f"prompt_input_missing: {', '.join(missing)}", retry=False)
    return _PLACEHOLDER.sub(lambda match: values[match.group(1)], template)
