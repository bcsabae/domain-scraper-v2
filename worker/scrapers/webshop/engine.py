from intel_framework import CrawlResult, EngineConfig

_URL_MARKERS = (
    ("shopify", "shopify"),
    ("shoprenter", "shoprenter"),
)

_HTML_MARKERS = (
    ("shopify", "cdn.shopify.com", True),
    ("shoprenter", "shoprenter.hu", True),
    ("wordpress", "/wp-content", True),
    ("unas", "unas", False),
)


def _contains(html: str, marker: str, case_sensitive: bool) -> bool:
    return marker in html if case_sensitive else marker in html.lower()


def webshop_engine(crawl: CrawlResult, config: EngineConfig) -> str | None:
    for page in crawl.pages:
        for engine, marker in _URL_MARKERS:
            if marker in page.url:
                return engine
    html = crawl.all_html()
    for engine, marker, case_sensitive in _HTML_MARKERS:
        if _contains(html, marker, case_sensitive):
            return engine
    return None
