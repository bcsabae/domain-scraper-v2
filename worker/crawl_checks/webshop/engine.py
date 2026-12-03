from __future__ import annotations

from crawl_engine import CrawlResult, EngineConfig

URL_MARKERS = (
    ("shopify", "shopify"),
    ("shoprenter", "shoprenter"),
)

HTML_MARKERS = (
    ("shopify", "cdn.shopify.com", True),
    ("shoprenter", "shoprenter.hu", True),
    ("wordpress", "/wp-content", True),
    ("unas", "unas", False),
)


def contains_marker(html: str, marker: str, case_sensitive: bool) -> bool:
    return marker in html if case_sensitive else marker in html.lower()


def webshop_engine(crawl: CrawlResult, config: EngineConfig) -> str | None:
    for page in crawl.pages:
        for engine, marker in URL_MARKERS:
            if marker in page.url:
                return engine
    for engine, marker, case_sensitive in HTML_MARKERS:
        if any(contains_marker(page.raw_html, marker, case_sensitive) for page in crawl.pages):
            return engine
    return None
