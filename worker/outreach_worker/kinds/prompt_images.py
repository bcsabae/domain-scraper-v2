from __future__ import annotations

import base64

from ..handlers import JobControl
from .prompt_inputs import require_crawl_run
from .stored_crawl import CrawlRunRef, stored_object

IMAGES = "images"
JPEG_DATA_URI_PREFIX = "data:image/jpeg;base64,"


def screenshot_paths(kinds: list[str], crawl_run: CrawlRunRef | None) -> list[str]:
    if not kinds:
        return []
    paths = {shot.kind: shot.path for shot in require_crawl_run(crawl_run, IMAGES).screenshots or []}
    return [paths[kind] for kind in dict.fromkeys(kinds) if kind in paths]


def screenshot_images(kinds: list[str], crawl_run: CrawlRunRef | None, control: JobControl) -> list[str]:
    return [
        JPEG_DATA_URI_PREFIX + base64.b64encode(stored_object(control, path, "screenshot_not_found")).decode("ascii")
        for path in screenshot_paths(kinds, crawl_run)
    ]
