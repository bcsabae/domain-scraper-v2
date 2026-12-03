from __future__ import annotations

import logging
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import httpx
from playwright.sync_api import Page as BrowserPage

from .browser import navigate, open_page
from .config import CrawlConfig
from .guard_proxy import GuardProxy
from .isolation import IsolationFailure, IsolationTimeout, run_isolated
from .network import NetworkPolicy
from .proxy_wire import BLOCKED, GUARD_HEADER, UNREACHABLE

logger = logging.getLogger(__name__)

KILL_BUFFER_SECONDS = 3
BROWSER_START_SECONDS = 15
MAX_BODY_BYTES = 10 * 1024 * 1024


class FetchError(Exception):
    pass


@dataclass(frozen=True)
class Fetched:
    html: str
    final_url: str


def browser_deadline_seconds(crawl: CrawlConfig, browser_start_seconds: float = BROWSER_START_SECONDS) -> float:
    return browser_start_seconds + crawl.request_timeout + KILL_BUFFER_SECONDS


def run_browser_isolated[T](
    target: Callable[..., T], args: tuple[Any, ...], crawl: CrawlConfig, browser_start_seconds: float
) -> T:
    return run_isolated(target, args, browser_deadline_seconds(crawl, browser_start_seconds))


def fetch(url: str, crawl: CrawlConfig, policy: NetworkPolicy, browser_start_seconds: float) -> Fetched:
    if crawl.fetch_strategy == "httpx":
        return fetch_httpx(url, crawl, policy)
    if crawl.fetch_strategy == "playwright":
        return fetch_playwright_isolated(url, crawl, policy, browser_start_seconds)
    try:
        return fetch_httpx(url, crawl, policy)
    except FetchError as exc:
        logger.debug("httpx failed for %s (%s), falling back to playwright", url, exc)
        return fetch_playwright_isolated(url, crawl, policy, browser_start_seconds)


def fetch_httpx(url: str, crawl: CrawlConfig, policy: NetworkPolicy) -> Fetched:
    with GuardProxy(policy, crawl.proxy_url, crawl.request_timeout) as guard:
        try:
            return _fetch_through(guard, url, crawl)
        except FetchError:
            raise
        except httpx.ProxyError as exc:
            reason = BLOCKED if str(exc).startswith("403") else UNREACHABLE
            raise FetchError(guard.refusal(str(exc.request.url), reason)) from exc
        except Exception as exc:
            raise FetchError(str(exc) or type(exc).__name__) from exc


def _fetch_through(guard: GuardProxy, url: str, crawl: CrawlConfig) -> Fetched:
    deadline = time.monotonic() + crawl.request_timeout
    with (
        httpx.Client(
            timeout=crawl.request_timeout,
            headers={"User-Agent": crawl.user_agent},
            proxy=guard.url,
            follow_redirects=True,
            trust_env=False,
        ) as client,
        client.stream("GET", url) as response,
    ):
        refusal = guard.refusal(str(response.url), response.headers.get(GUARD_HEADER))
        if refusal:
            raise FetchError(refusal)
        if response.status_code >= 400:
            raise FetchError(f"HTTP {response.status_code}")
        html = _read_body(response, deadline).decode(response.encoding or "utf-8", errors="replace")
        if not html.strip():
            raise FetchError("empty response body")
        return Fetched(html=html, final_url=str(response.url))


def _read_body(response: httpx.Response, deadline: float) -> bytes:
    body = bytearray()
    for chunk in response.iter_bytes():
        body += chunk
        if len(body) > MAX_BODY_BYTES:
            raise FetchError(f"response body over {MAX_BODY_BYTES} bytes")
        if time.monotonic() > deadline:
            raise FetchError("response deadline exceeded")
    return bytes(body)


def fetch_playwright_isolated(
    url: str, crawl: CrawlConfig, policy: NetworkPolicy, browser_start_seconds: float = BROWSER_START_SECONDS
) -> Fetched:
    try:
        return run_browser_isolated(fetch_playwright, (url, crawl, policy), crawl, browser_start_seconds)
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
        guard.raise_if_refused()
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
