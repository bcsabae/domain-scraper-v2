from __future__ import annotations

import json
import re
from collections.abc import Mapping
from typing import Any

from ..handlers import JobControl, JobFailure
from ..models import Job
from .enricher_context import company_of
from .job_context import optional_context_part
from .stored_crawl import CrawlRunRef, stored_crawl

ALL_URLS = "all_urls"
URL_SEPARATOR = ","
_PLACEHOLDER = re.compile(r"\{\{\s*([A-Za-z0-9_]+)\s*\}\}")


def as_text(value: Any) -> str:
    if isinstance(value, str):
        return value
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def crawl_run_of(job: Job) -> CrawlRunRef | None:
    return optional_context_part(job, "crawl_run", CrawlRunRef, "crawl_run")


def require_crawl_run(crawl_run: CrawlRunRef | None, name: str) -> CrawlRunRef:
    if crawl_run is None:
        raise JobFailure(f"crawl_run_required: {name}", retry=False)
    return crawl_run


def crawled_urls(crawl_run: CrawlRunRef | None, control: JobControl) -> str:
    crawl = stored_crawl(control, require_crawl_run(crawl_run, ALL_URLS))
    return URL_SEPARATOR.join(page.url for page in crawl.pages)


def named_input(crawl_run: CrawlRunRef | None, company: dict[str, Any], name: str) -> str:
    extracts = (crawl_run.extracts if crawl_run else None) or {}
    if name in extracts:
        return as_text(extracts[name])
    if name in company:
        return as_text(company[name])
    require_crawl_run(crawl_run, name)
    return ""


def prompt_inputs(names: list[str], job: Job, control: JobControl) -> dict[str, str]:
    crawl_run = crawl_run_of(job)
    company = company_of(job)
    return {
        name: crawled_urls(crawl_run, control) if name == ALL_URLS else named_input(crawl_run, company, name)
        for name in names
    }


def filled_template(template: str, values: Mapping[str, str]) -> str:
    missing = sorted({name for name in _PLACEHOLDER.findall(template) if name not in values})
    if missing:
        raise JobFailure(f"prompt_input_missing: {', '.join(missing)}", retry=False)
    return _PLACEHOLDER.sub(lambda match: values[match.group(1)], template)
