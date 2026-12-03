from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Any, Literal

from pydantic import Field

from .models import FailedPage
from .storage import file_name_of
from .strict import StrictModel


class Screenshot(StrictModel):
    url: str
    kind: str
    path: str
    w: int
    h: int


class ScreenshotError(StrictModel):
    kind: str
    url: str
    error: str


class CrawlStats(StrictModel):
    pages: int = 0
    page_types: dict[str, int] = Field(default_factory=dict)
    failed_pages: list[FailedPage] = Field(default_factory=list)
    skipped_pages: list[FailedPage] = Field(default_factory=list)
    skipped_candidates: list[str] = Field(default_factory=list)
    check_errors: dict[str, str] = Field(default_factory=dict)
    screenshot_errors: list[ScreenshotError] = Field(default_factory=list)
    screenshots_missing: list[str] = Field(default_factory=list)


class Upload(StrictModel):
    local_path: Path
    object_name: str
    content_type: str


class CrawlOutcome(StrictModel):
    status: Literal["done", "empty", "failed"]
    error: str | None = None
    signals: dict[str, bool] = Field(default_factory=dict)
    facts: dict[str, Any] = Field(default_factory=dict)
    extracts: dict[str, Any] = Field(default_factory=dict)
    stats: CrawlStats = Field(default_factory=CrawlStats)
    config: dict[str, Any]
    raw_path: str | None = None
    raw_bytes: int | None = None
    screenshots: list[Screenshot] = Field(default_factory=list)
    started_at: datetime
    finished_at: datetime
    output_dir: Path = Field(exclude=True)

    def local_file(self, object_path: str) -> Path:
        return self.output_dir / file_name_of(object_path)

    def uploads(self) -> list[Upload]:
        files = [(self.raw_path, "application/gzip")] if self.raw_path else []
        files += [(screenshot.path, "image/jpeg") for screenshot in self.screenshots]
        return [
            Upload(local_path=self.local_file(name), object_name=name, content_type=content_type)
            for name, content_type in files
        ]
