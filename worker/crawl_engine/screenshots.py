from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

from net_guard.network import NetworkPolicy

from .browser import navigate, open_page
from .config import CrawlConfig
from .fetching import run_browser_isolated
from .isolation import IsolationFailure, IsolationTimeout
from .models import CrawlResult
from .outcome import Screenshot, ScreenshotError
from .storage import object_name, screenshot_file_name

VIEWPORT = {"width": 1280, "height": 800}
JPEG_QUALITY = 70


@dataclass
class ScreenshotReport:
    screenshots: list[Screenshot] = field(default_factory=list)
    errors: list[ScreenshotError] = field(default_factory=list)
    missing: list[str] = field(default_factory=list)


def capture_screenshot(url: str, path: str, crawl: CrawlConfig, policy: NetworkPolicy) -> None:
    with open_page(crawl, policy, viewport=VIEWPORT) as (page, guard):
        navigate(page, guard, url, crawl)
        page.screenshot(path=path, type="jpeg", quality=JPEG_QUALITY, full_page=False)


def take_screenshots(
    result: CrawlResult,
    crawl: CrawlConfig,
    policy: NetworkPolicy,
    output_dir: Path,
    object_prefix: str,
    browser_start_seconds: float,
) -> ScreenshotReport:
    report = ScreenshotReport()
    for kind in dict.fromkeys(crawl.screenshots):
        page = result.page_by_type(kind)
        if page is None:
            report.missing.append(kind)
            continue
        file_name = screenshot_file_name(kind)
        path = output_dir / file_name
        try:
            run_browser_isolated(capture_screenshot, (page.url, str(path), crawl, policy), crawl, browser_start_seconds)
        except (IsolationTimeout, IsolationFailure) as exc:
            report.errors.append(ScreenshotError(kind=kind, url=page.url, error=str(exc)))
            continue
        report.screenshots.append(
            Screenshot(
                url=page.url,
                kind=kind,
                path=object_name(object_prefix, file_name),
                w=VIEWPORT["width"],
                h=VIEWPORT["height"],
            )
        )
    return report
