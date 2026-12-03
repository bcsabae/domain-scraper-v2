from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager

from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import Page as BrowserPage
from playwright.sync_api import Request, sync_playwright
from playwright_stealth import Stealth

from .config import CrawlConfig
from .guard_proxy import GUARD_HEADER, UNREACHABLE, GuardProxy
from .network import BlockedAddressError, NetworkPolicy

PROXY_BYPASS_NOTHING = "<-loopback>"


class NavigationGuard:
    def __init__(self, page: BrowserPage, proxy: GuardProxy) -> None:
        self._page = page
        self._proxy = proxy
        self._navigations: list[str] = []
        page.on("request", self._observe)

    def _observe(self, request: Request) -> None:
        if request.is_navigation_request() and request.frame == self._page.main_frame:
            self._navigations.append(request.url)

    def raise_if_blocked(self) -> None:
        for url in self._navigations:
            verdict = self._proxy.verdict_for(url)
            if verdict is not None:
                raise BlockedAddressError(verdict)


@contextmanager
def open_page(
    crawl: CrawlConfig, policy: NetworkPolicy, viewport: dict[str, int] | None = None
) -> Iterator[tuple[BrowserPage, NavigationGuard]]:
    manager = sync_playwright()
    if crawl.stealth_mode:
        manager = Stealth().use_sync(manager)
    with GuardProxy(policy, crawl.proxy_url, crawl.request_timeout) as proxy, manager as playwright:
        browser = getattr(playwright, crawl.playwright_browser).launch(
            proxy={"server": proxy.url, "bypass": PROXY_BYPASS_NOTHING}
        )
        try:
            context = browser.new_context(user_agent=crawl.user_agent, service_workers="block", viewport=viewport)
            page = context.new_page()
            yield page, NavigationGuard(page, proxy)
        finally:
            browser.close()


class DestinationUnreachable(Exception):
    pass


def navigate(page: BrowserPage, guard: NavigationGuard, url: str, crawl: CrawlConfig) -> None:
    try:
        response = page.goto(url, wait_until=crawl.page_load_wait, timeout=crawl.request_timeout * 1000)
    except PlaywrightError:
        guard.raise_if_blocked()
        raise
    guard.raise_if_blocked()
    if response is not None and response.headers.get(GUARD_HEADER) == UNREACHABLE:
        raise DestinationUnreachable(f"unreachable: {response.url}")
