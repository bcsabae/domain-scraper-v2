from __future__ import annotations

import pytest

from crawl_engine.config import CrawlConfig
from crawl_engine.urls import bare_host, is_followable

SEED_HOST = "www.example.hu"


@pytest.mark.parametrize(
    ("url", "without_subdomains", "with_subdomains"),
    [
        ("https://www.example.hu/kapcsolat", True, True),
        ("https://example.hu/kapcsolat", True, True),
        ("https://Example.HU/kapcsolat", True, True),
        ("https://example.hu:443/kapcsolat", True, True),
        ("https://shop.example.hu/", False, True),
        ("https://www.facebook.com/exampleshop", False, False),
        ("https://barion.com/fizetes", False, False),
        ("https://notexample.hu/", False, False),
        ("https://example.hu.evil.test/", False, False),
    ],
)
def test_only_the_companys_own_site_is_followed(url: str, without_subdomains: bool, with_subdomains: bool) -> None:
    assert is_followable(url, SEED_HOST, CrawlConfig(follow_subdomains=False)) is without_subdomains
    assert is_followable(url, SEED_HOST, CrawlConfig(follow_subdomains=True)) is with_subdomains


def test_bare_host_ignores_www_case_and_port() -> None:
    assert bare_host("WWW.Example.hu:8443") == "example.hu"
