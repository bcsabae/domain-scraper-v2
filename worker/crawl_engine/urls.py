from __future__ import annotations

import re
from urllib.parse import urlparse, urlunparse

from net_guard.network import ALLOWED_SCHEMES

from .config import CrawlConfig


def bare_host(netloc: str) -> str:
    return (urlparse(f"//{netloc}").hostname or "").removeprefix("www.")


def normalise_seed(url: str) -> str:
    if not url.startswith("http"):
        url = "https://" + url
    parsed = urlparse(url)
    return urlunparse((parsed.scheme, parsed.netloc, "/", "", "", ""))


def normalise_path(path: str) -> str:
    return path.rstrip("/") or "/"


def normalise_url(url: str, crawl: CrawlConfig) -> str | None:
    parsed = urlparse(url)
    if parsed.scheme not in ALLOWED_SCHEMES:
        return None
    path = parsed.path or "/"
    ext = path.rsplit(".", 1)[-1].lower() if "." in path.split("/")[-1] else ""
    if f".{ext}" in crawl.skip_extensions:
        return None
    query = "" if crawl.strip_query_strings else parsed.query
    return urlunparse((parsed.scheme, parsed.netloc, path, "", query, ""))


def is_excluded(url: str, crawl: CrawlConfig) -> bool:
    path = urlparse(url).path
    return any(re.search(pattern, path, re.IGNORECASE) for pattern in crawl.exclude_patterns)


def is_same_site(url: str, seed_host: str, follow_subdomains: bool) -> bool:
    host = bare_host(urlparse(url).netloc)
    site = bare_host(seed_host)
    return host == site or (follow_subdomains and host.endswith(f".{site}"))


def is_followable(url: str, seed_host: str, crawl: CrawlConfig) -> bool:
    return is_same_site(url, seed_host, crawl.follow_subdomains) and not is_excluded(url, crawl)
