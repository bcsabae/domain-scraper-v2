from __future__ import annotations

import logging
from dataclasses import dataclass

import httpx
from playwright.sync_api import Page as BrowserPage

from .browser import navigate, open_page
from .config import CrawlConfig
from .guarded_http import GuardedTransport
from .isolation import IsolationFailure, IsolationTimeout, run_isolated
from .network import NetworkPolicy, UrlGuard

logger = logging.getLogger(__name__)

KILL_BUFFER_SECONDS = 3


class FetchError(Exception):
    pass


@dataclass(frozen=True)
class Fetched:
    html: str
    final_url: str


def browser_deadline_seconds(crawl: CrawlConfig) -> float:
    return crawl.request_timeout + KILL_BUFFER_SECONDS


def fetch(url: str, crawl: CrawlConfig, policy: NetworkPolicy) -> Fetched:
    if crawl.fetch_strategy == "httpx":
        return fetch_httpx(url, crawl, policy)
    if crawl.fetch_strategy == "playwright":
        return fetch_playwright_isolated(url, crawl, policy)
    try:
        return fetch_httpx(url, crawl, policy)
    except FetchError as exc:
        logger.debug("httpx failed for %s (%s), falling back to playwright", url, exc)
        return fetch_playwright_isolated(url, crawl, policy)


def fetch_httpx(url: str, crawl: CrawlConfig, policy: NetworkPolicy) -> Fetched:
    guard = UrlGuard(policy)
    try:
        with httpx.Client(
            timeout=crawl.request_timeout,
            headers={"User-Agent": crawl.user_agent},
            transport=GuardedTransport(policy, crawl.proxy_url),
            follow_redirects=True,
            trust_env=False,
            event_hooks={"request": [lambda request: guard.check(str(request.url))]},
        ) as client:
            response = client.get(url)
            if response.status_code >= 400:
                raise FetchError(f"HTTP {response.status_code}")
            if not response.text.strip():
                raise FetchError("empty response body")
            return Fetched(html=response.text, final_url=str(response.url))
    except FetchError:
        raise
    except Exception as exc:
        raise FetchError(str(exc) or type(exc).__name__) from exc


def fetch_playwright_isolated(url: str, crawl: CrawlConfig, policy: NetworkPolicy) -> Fetched:
    try:
        return run_isolated(fetch_playwright, (url, crawl, policy), browser_deadline_seconds(crawl))
    except IsolationTimeout as exc:
        logger.warning("playwright fetch wedged for %s, killed", url)
        raise FetchError("playwright timed out") from exc
    except IsolationFailure as exc:
        raise FetchError(str(exc)) from exc


def fetch_playwright(url: str, crawl: CrawlConfig, policy: NetworkPolicy) -> Fetched:
    with open_page(crawl, policy) as (page, guard):
        navigate(page, guard, url, crawl)
        html = page.content()
        if crawl.load_iframes:
            html += _iframes_html(page)
        guard.raise_if_blocked()
        if not html.strip():
            raise FetchError("empty page content")
        return Fetched(html=html, final_url=page.url)


def _iframes_html(page: BrowserPage) -> str:
    parts: list[str] = []
    for frame in page.frames[1:]:
        try:
            frame_html = frame.content()
        except Exception as exc:
            logger.debug("iframe content failed for %s: %s", frame.url, exc)
            continue
        if frame_html and frame_html.strip():
            parts.append(f"\n<!-- iframe: {frame.url} -->\n{frame_html}")
    return "".join(parts)
