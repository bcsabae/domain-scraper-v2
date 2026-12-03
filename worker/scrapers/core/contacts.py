from intel_framework import CrawlResult, EngineConfig


def _is_excluded(domain: str, excluded_domains: set[str]) -> bool:
    return any(domain == d or domain.endswith("." + d) for d in excluded_domains)


def contact_extracts(crawl: CrawlResult, config: EngineConfig) -> dict[str, list[dict] | None]:
    generic_prefixes = set(config.contacts.generic_prefixes)
    excluded_domains = set(config.contacts.excluded_domains)
    seen: set[str] = set()
    named: list[dict] = []
    generic: list[dict] = []
    for page in crawl.pages:
        for email in page.emails:
            if email in seen:
                continue
            seen.add(email)
            prefix, domain = email.split("@")[0].lower(), email.split("@")[1].lower()
            if _is_excluded(domain, excluded_domains):
                continue
            entry = {"email": email, "page_url": page.url}
            (generic if prefix in generic_prefixes else named).append(entry)
    return {"contacts": named or None, "generic_contacts": generic or None}
