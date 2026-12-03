import re

from intel_framework import CrawlResult, EngineConfig

_PHONE_RE = re.compile(
    r"(?:\+36|06)[\s\-]?(?:\d{2}[\s\-]?\d{3}[\s\-]?\d{4}|\d{1,2}[\s\-]?\d{3,4}[\s\-]?\d{4})"
    r"|\b\d{2,3}[\s\-]\d{3,4}[\s\-]\d{4}\b"
)
_LONG_SUBSCRIBER_PREFIXES = {"20", "21", "30", "31", "50", "70"}


def canonical_phone(raw: str) -> str | None:
    digits = re.sub(r"\D", "", raw)
    national = digits[2:] if digits.startswith(("36", "06")) else digits
    if national.startswith("1"):
        valid = len(national) == 8
    elif national[:1] in ("", "0"):
        valid = False
    elif national[:2] in _LONG_SUBSCRIBER_PREFIXES:
        valid = len(national) == 9
    else:
        valid = len(national) == 8
    return f"+36{national}" if valid else None


def page_phones(html: str) -> list[str]:
    return sorted({phone for phone in map(canonical_phone, _PHONE_RE.findall(html)) if phone})


def phones(crawl: CrawlResult, config: EngineConfig) -> list | None:
    seen: set[str] = set()
    result = []
    for page in crawl.pages:
        for phone in page_phones(page.raw_html):
            if phone not in seen:
                seen.add(phone)
                result.append({"phone": phone, "page_url": page.url})
    return result or None
