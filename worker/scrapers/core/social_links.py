import re

from intel_framework import CrawlResult, EngineConfig

_PATTERNS = {
    "facebook": re.compile(r'https?://(www\.)?facebook\.com/[^\s"\'<>]+'),
    "instagram": re.compile(r'https?://(www\.)?instagram\.com/[^\s"\'<>]+'),
    "linkedin": re.compile(r'https?://(www\.)?linkedin\.com/[^\s"\'<>]+'),
}


def social_links(crawl: CrawlResult, config: EngineConfig) -> dict | None:
    found = {}
    for page in crawl.pages:
        for name, pattern in _PATTERNS.items():
            if name in found:
                continue
            match = pattern.search(page.raw_html)
            if match:
                found[name] = match.group(0).rstrip("/?")
    return found or None
