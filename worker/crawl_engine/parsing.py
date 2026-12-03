from __future__ import annotations

import re
from datetime import datetime
from urllib.parse import urljoin, urlparse

from bs4 import BeautifulSoup

from .config import EngineConfig, PageClassificationConfig
from .models import Page

EMAIL_LOCAL_MAX = 64
EMAIL_DOMAIN_MAX = 253
EMAIL_TLD_MAX = 24
_EMAIL_RE = re.compile(
    rf"[a-zA-Z0-9._%+\-]{{1,{EMAIL_LOCAL_MAX}}}@[a-zA-Z0-9.\-]{{1,{EMAIL_DOMAIN_MAX}}}\.[a-zA-Z]{{2,{EMAIL_TLD_MAX}}}"
)
_EXTENSION_TAIL = re.compile(r"[a-zA-Z0-9]*")
FILE_EXTENSIONS = (
    "png",
    "jpg",
    "jpeg",
    "gif",
    "svg",
    "webp",
    "avif",
    "ico",
    "bmp",
    "tif",
    "tiff",
    "css",
    "js",
    "pdf",
    "woff",
    "woff2",
    "ttf",
    "otf",
    "eot",
    "mp4",
    "webm",
    "mp3",
    "zip",
)


def is_file_name(match: re.Match[str]) -> bool:
    extension = match.group().rsplit(".", 1)[-1] + _EXTENSION_TAIL.match(match.string, match.end()).group()
    return extension.lower() in FILE_EXTENSIONS


def page_emails(html: str) -> list[str]:
    return list(dict.fromkeys(match.group() for match in _EMAIL_RE.finditer(html) if not is_file_name(match)))


def parse_page(url: str, depth: int, html: str, fetched_at: datetime, config: EngineConfig) -> Page:
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup(["script", "style", "noscript"]):
        tag.decompose()
    return Page(
        url=url,
        depth=depth,
        page_type=classify_page(url, soup, config.page_classification),
        raw_html=html,
        parsed_text=re.sub(r"\s+", " ", soup.get_text(separator=" ")).strip(),
        links=[urljoin(url, anchor["href"].strip()) for anchor in soup.find_all("a", href=True)],
        emails=page_emails(html),
        fetched_at=fetched_at,
    )


def classify_page(url: str, soup: BeautifulSoup, classification: PageClassificationConfig) -> str:
    path = urlparse(url).path or "/"
    if path in classification.home_paths:
        return "home"
    for rule in classification.rules:
        if re.search(rule.pattern, path, re.IGNORECASE):
            return rule.type
    title_tag = soup.find("title")
    title_text = title_tag.get_text().lower() if title_tag else ""
    for page_type, keywords in classification.title_keywords.items():
        if any(keyword.lower() in title_text for keyword in keywords):
            return page_type
    return classification.default_type
