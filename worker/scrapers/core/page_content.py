import trafilatura

from intel_framework import CrawlResult, EngineConfig

_TARGET_TYPES = ("home", "about", "contact", "imprint")


def page_content(crawl: CrawlResult, config: EngineConfig) -> dict | None:
    result = {}
    for page_type in _TARGET_TYPES:
        texts = []
        for page in crawl.pages_by_type(page_type):
            text = trafilatura.extract(page.raw_html, include_comments=False, include_tables=False)
            if text and text.strip():
                texts.append(text.strip())
        if texts:
            result[page_type] = texts
    return result or None
