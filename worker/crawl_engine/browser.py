from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager

from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import Page as BrowserPage
from playwright.sync_api import Request, sync_playwright
from playwright_stealth import Stealth

from net_guard.guard_proxy import DestinationRefused, GuardProxy
from net_guard.network import NetworkPolicy
from net_guard.proxy_wire import GUARD_HEADER

from .config import CrawlConfig
from .isolation import scrubbed_environment

PROXY_BYPASS_NOTHING = "<-loopback>"
CHROMIUM_ARGS = ["--force-webrtc-ip-handling-policy=disable_non_proxied_udp"]


class NavigationGuard:
    def __init__(self, page: BrowserPage, proxy: GuardProxy) -> None:
        self._page = page
        self._proxy = proxy
        self._navigations: list[str] = []
        page.on("request", self._observe)

    def _observe(self, request: Request) -> None:
        if request.is_navigation_request() and request.frame == self._page.main_frame:
            self._navigations.append(request.url)

    def raise_if_refused(self, url: str | None = None, guard_reason: str | None = None) -> None:
        for navigation in self._navigations:
            verdict = self._proxy.verdict_for(navigation)
            if verdict:
                raise DestinationRefused(verdict)
        refusal = self._proxy.refusal(url, guard_reason) if url else None
        if refusal:
            raise DestinationRefused(refusal)


@contextmanager
def open_page(
    crawl: CrawlConfig, policy: NetworkPolicy, viewport: dict[str, int] | None = None
) -> Iterator[tuple[BrowserPage, NavigationGuard]]:
    manager = sync_playwright()
    if crawl.stealth_mode:
        manager = Stealth().use_sync(manager)
    with GuardProxy(policy, crawl.proxy_url, crawl.request_timeout) as proxy, manager as playwright:
        browser = playwright.chromium.launch(
            proxy={"server": proxy.url, "bypass": PROXY_BYPASS_NOTHING},
            args=CHROMIUM_ARGS,
            chromium_sandbox=True,
            env=scrubbed_environment(),
        )
        try:
            context = browser.new_context(user_agent=crawl.user_agent, service_workers="block", viewport=viewport)
            page = context.new_page()
            yield page, NavigationGuard(page, proxy)
        finally:
            browser.close()


def navigate(page: BrowserPage, guard: NavigationGuard, url: str, crawl: CrawlConfig) -> None:
    try:
        response = page.goto(url, wait_until=crawl.page_load_wait, timeout=crawl.request_timeout * 1000)
    except PlaywrightError:
        guard.raise_if_refused()
        raise
    if response is None:
        guard.raise_if_refused()
    else:
        guard.raise_if_refused(response.url, response.headers.get(GUARD_HEADER))
