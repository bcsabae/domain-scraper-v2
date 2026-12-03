from __future__ import annotations

from crawl_engine import CrawlResult, EngineConfig

CONTACTS = "contacts"
GENERIC_CONTACTS = "generic_contacts"

ContactEntry = dict[str, str]


def is_excluded_domain(domain: str, excluded_domains: set[str]) -> bool:
    return any(domain == excluded or domain.endswith("." + excluded) for excluded in excluded_domains)


def contact_extracts(crawl: CrawlResult, config: EngineConfig) -> dict[str, list[ContactEntry] | None]:
    generic_prefixes = set(config.contacts.generic_prefixes)
    excluded_domains = set(config.contacts.excluded_domains)
    seen: set[str] = set()
    named: list[ContactEntry] = []
    generic: list[ContactEntry] = []
    for page in crawl.pages:
        for email in page.emails:
            if email in seen:
                continue
            seen.add(email)
            local_part, _, domain = email.lower().partition("@")
            if is_excluded_domain(domain, excluded_domains):
                continue
            entry = {"email": email, "page_url": page.url}
            (generic if local_part in generic_prefixes else named).append(entry)
    return {CONTACTS: named or None, GENERIC_CONTACTS: generic or None}
