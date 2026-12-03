from __future__ import annotations

from crawl_engine import Check, single_extract

from .contacts import CONTACTS, GENERIC_CONTACTS, contact_extracts
from .page_content import page_content
from .social_links import social_links

PAGE_CONTENT = "page_content"
SOCIAL_LINKS = "social_links"

CORE_CHECKS: dict[str, Check] = {
    CONTACTS: Check(extract_keys=(CONTACTS, GENERIC_CONTACTS), extract=contact_extracts),
    PAGE_CONTENT: single_extract(PAGE_CONTENT, page_content),
    SOCIAL_LINKS: single_extract(SOCIAL_LINKS, social_links),
}
