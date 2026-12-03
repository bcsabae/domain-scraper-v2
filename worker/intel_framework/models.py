from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime


@dataclass(frozen=True)
class Page:
    url: str
    depth: int
    page_type: str
    raw_html: str
    parsed_text: str
    links: list[str]
    emails: list[str]
    fetched_at: datetime


@dataclass(frozen=True)
class FailedPage:
    url: str
    depth: int
    reason: str


@dataclass
class CrawlResult:
    pages: list[Page] = field(default_factory=list)

    def page_by_type(self, page_type: str) -> Page | None:
        return next((p for p in self.pages if p.page_type == page_type), None)

    def pages_by_type(self, page_type: str) -> list[Page]:
        return self.pages_of_types((page_type,))

    def pages_of_types(self, page_types: tuple[str, ...]) -> list[Page]:
        return [p for p in self.pages if p.page_type in page_types]

    def all_html(self) -> str:
        return "\n".join(p.raw_html for p in self.pages)

    def all_text(self) -> str:
        return "\n".join(p.parsed_text for p in self.pages)
