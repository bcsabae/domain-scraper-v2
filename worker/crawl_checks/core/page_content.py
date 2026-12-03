from __future__ import annotations

import warnings

from urllib3.exceptions import DependencyWarning

from crawl_engine import CrawlResult, EngineConfig

SOCKS_SUPPORT_MODULE = r"urllib3\.contrib\.socks"

with warnings.catch_warnings():
    warnings.filterwarnings("ignore", category=DependencyWarning, module=SOCKS_SUPPORT_MODULE)
    import trafilatura

CONTENT_PAGE_TYPES = ("home", "about", "contact", "imprint")


def page_content(crawl: CrawlResult, config: EngineConfig) -> dict[str, list[str]] | None:
    result: dict[str, list[str]] = {}
    for page_type in CONTENT_PAGE_TYPES:
        texts: list[str] = []
        for page in crawl.pages_by_type(page_type):
            text = trafilatura.extract(page.raw_html, include_comments=False, include_tables=False)
            if text and text.strip():
                texts.append(text.strip())
        if texts:
            result[page_type] = texts
    return result or None
