from __future__ import annotations

import re

from crawl_engine import CrawlResult, EngineConfig

PHONE_RE = re.compile(
    r"(?:\+36|06)[\s\-]?(?:\d{2}[\s\-]?\d{3}[\s\-]?\d{4}|\d{1,2}[\s\-]?\d{3,4}[\s\-]?\d{4})"
    r"|\b\d{2,3}[\s\-]\d{3,4}[\s\-]\d{4}\b"
)
LONG_SUBSCRIBER_PREFIXES = {"20", "21", "30", "31", "50", "70"}
COUNTRY_CODE = "+36"
DIALLING_PREFIXES = ("36", "06")
DIALLING_PREFIX_LENGTH = 2
BUDAPEST_AREA_CODE = "1"
SHORT_NUMBER_DIGITS = 8
LONG_NUMBER_DIGITS = 9


def canonical_phone(raw: str) -> str | None:
    digits = re.sub(r"\D", "", raw)
    national = digits[DIALLING_PREFIX_LENGTH:] if digits.startswith(DIALLING_PREFIXES) else digits
    if national.startswith(BUDAPEST_AREA_CODE):
        valid = len(national) == SHORT_NUMBER_DIGITS
    elif national[:1] in ("", "0"):
        valid = False
    elif national[:2] in LONG_SUBSCRIBER_PREFIXES:
        valid = len(national) == LONG_NUMBER_DIGITS
    else:
        valid = len(national) == SHORT_NUMBER_DIGITS
    return f"{COUNTRY_CODE}{national}" if valid else None


def page_phones(html: str) -> list[str]:
    return sorted({phone for phone in map(canonical_phone, PHONE_RE.findall(html)) if phone})


def phones(crawl: CrawlResult, config: EngineConfig) -> list[dict[str, str]] | None:
    seen: set[str] = set()
    result: list[dict[str, str]] = []
    for page in crawl.pages:
        for phone in page_phones(page.raw_html):
            if phone not in seen:
                seen.add(phone)
                result.append({"phone": phone, "page_url": page.url})
    return result or None
