from __future__ import annotations

import logging
import random
import re
import time
from collections import deque
from dataclasses import dataclass, field
from datetime import UTC, datetime
from urllib.parse import urlparse

from net_guard.network import NetworkPolicy

from .config import CrawlConfig, EngineConfig
from .fetching import Fetched, FetchError, fetch
from .models import CrawlResult, FailedPage, Page
from .page_store import MAX_CRAWL_RAW_BYTES
from .parsing import parse_page
from .urls import bare_host, is_followable, normalise_path, normalise_seed, normalise_url

logger = logging.getLogger(__name__)

CRAWL_RAW_BYTES_EXCEEDED = "crawl_raw_bytes_exceeded"
HTML_ENCODING = "utf-8"


@dataclass
class CrawlReport:
    result: CrawlResult
    failed_pages: list[FailedPage] = field(default_factory=list)
    skipped_pages: list[FailedPage] = field(default_factory=list)
    skipped_candidates: list[str] = field(default_factory=list)
    raw_bytes: int = 0

    def admit(self, url: str, depth: int, html: str, max_raw_bytes: int) -> bool:
        size = len(html.encode(HTML_ENCODING))
        if self.raw_bytes + size > max_raw_bytes:
            self.skipped_pages.append(FailedPage(url=url, depth=depth, reason=CRAWL_RAW_BYTES_EXCEEDED))
            return False
        self.raw_bytes += size
        return True


class _Frontier:
    def __init__(self, seed: str, crawl: CrawlConfig) -> None:
        self._crawl = crawl
        self._priority: deque[tuple[str, int]] = deque()
        self._normal: deque[tuple[str, int]] = deque([(seed, 0)])
        self._visited: set[str] = set()
        self._path_visits: dict[str, int] = {}

    def normalise(self, url: str) -> str | None:
        return normalise_url(url, self._crawl)

    def claim(self, url: str) -> bool:
        if url in self._visited:
            return False
        self._visited.add(url)
        return True

    def next(self, remaining: int) -> tuple[str, int] | None:
        while (entry := self._pop(remaining)) is not None:
            url = self.normalise(entry[0])
            if url and self.claim(url) and not self._path_exhausted(url):
                return url, entry[1]
        return None

    def record_visit(self, url: str) -> None:
        key = _path_key(url)
        self._path_visits[key] = self._path_visits.get(key, 0) + 1

    def enqueue_links(self, page: Page, seed_host: str) -> None:
        for link in page.links:
            url = self.normalise(link)
            if not url or url in self._visited or not is_followable(url, seed_host, self._crawl):
                continue
            path = urlparse(url).path
            preferred = any(re.search(p, path, re.IGNORECASE) for p in self._crawl.preferred_paths)
            (self._priority if preferred else self._normal).append((url, page.depth + 1))

    def skipped_candidates(self) -> list[str]:
        return list(dict.fromkeys(url for url, _ in self._priority if url not in self._visited))

    def _pop(self, remaining: int) -> tuple[str, int] | None:
        if self._priority:
            return self._priority.popleft()
        if remaining > self._crawl.preferred_budget and self._normal:
            return self._normal.popleft()
        return None

    def _path_exhausted(self, url: str) -> bool:
        limit = self._crawl.max_visits_per_path
        return limit is not None and self._path_visits.get(_path_key(url), 0) >= limit


def _path_key(url: str) -> str:
    return normalise_path(urlparse(url).path)


def _fetch_candidate(
    url: str, depth: int, crawl: CrawlConfig, policy: NetworkPolicy, browser_start_seconds: float, report: CrawlReport
) -> Fetched | None:
    try:
        return fetch(url, crawl, policy, browser_start_seconds)
    except FetchError as exc:
        report.failed_pages.append(FailedPage(url=url, depth=depth, reason=str(exc) or "unknown error"))
        return None


def _landing_url(requested: str, fetched: Fetched, frontier: _Frontier) -> str | None:
    landed = frontier.normalise(fetched.final_url) or requested
    if landed != requested and not frontier.claim(landed):
        return None
    return landed


def _site_host(seed_host: str, landed: str, is_first_page: bool) -> str:
    landed_host = urlparse(landed).netloc
    return landed_host if is_first_page and bare_host(landed_host) != bare_host(seed_host) else seed_host


def _pause(crawl: CrawlConfig) -> None:
    delay_min, delay_max = crawl.request_delay_ms
    time.sleep(random.randint(delay_min, delay_max) / 1000)


def crawl(
    url: str,
    config: EngineConfig,
    policy: NetworkPolicy,
    browser_start_seconds: float,
    max_raw_bytes: int = MAX_CRAWL_RAW_BYTES,
) -> CrawlReport:
    cfg = config.crawl
    seed = normalise_seed(url)
    seed_host = urlparse(seed).netloc
    frontier = _Frontier(seed, cfg)
    report = CrawlReport(result=CrawlResult())
    pages = report.result.pages

    while len(pages) < cfg.max_pages:
        candidate = frontier.next(cfg.max_pages - len(pages))
        if candidate is None:
            break
        requested, depth = candidate
        fetched = _fetch_candidate(requested, depth, cfg, policy, browser_start_seconds, report)
        if fetched is None:
            continue
        landed = _landing_url(requested, fetched, frontier)
        if landed is None or not report.admit(landed, depth, fetched.html, max_raw_bytes):
            continue
        seed_host = _site_host(seed_host, landed, not pages)
        page = parse_page(landed, depth, fetched.html, datetime.now(UTC), config)
        pages.append(page)
        frontier.record_visit(requested)
        logger.info("[%d] %s (%s)", depth, requested, page.page_type)
        if depth < cfg.max_depth:
            frontier.enqueue_links(page, seed_host)
        _pause(cfg)

    report.skipped_candidates = frontier.skipped_candidates()
    return report
