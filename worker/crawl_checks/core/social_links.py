from __future__ import annotations

import re

from crawl_engine import CrawlResult, EngineConfig

SOCIAL_PATTERNS = {
    "facebook": re.compile(r'https?://(www\.)?facebook\.com/[^\s"\'<>]+'),
    "instagram": re.compile(r'https?://(www\.)?instagram\.com/[^\s"\'<>]+'),
    "linkedin": re.compile(r'https?://(www\.)?linkedin\.com/[^\s"\'<>]+'),
}
TRAILING_URL_CHARACTERS = "/?"


def social_links(crawl: CrawlResult, config: EngineConfig) -> dict[str, str] | None:
    found: dict[str, str] = {}
    for page in crawl.pages:
        for name, pattern in SOCIAL_PATTERNS.items():
            if name in found:
                continue
            match = pattern.search(page.raw_html)
            if match:
                found[name] = match.group(0).rstrip(TRAILING_URL_CHARACTERS)
    return found or None
