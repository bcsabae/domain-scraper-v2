import json
from datetime import UTC, datetime
from pathlib import Path

import pytest

from crawl_checks.core import CORE_CHECKS
from crawl_checks.hu import HU_CHECKS
from crawl_checks.hu.company_info import find_reg_number, find_tax_number
from crawl_checks.hu.phones import canonical_phone, page_phones
from crawl_checks.registry import CHECKS, DEFAULT_CHECKS
from crawl_checks.webshop import WEBSHOP_CHECKS
from crawl_checks.webshop.engine import webshop_engine
from crawl_engine import Check, CrawlResult, merge_registries, single_extract
from crawl_engine.checks import run_checks
from crawl_engine.parsing import parse_page
from crawl_engine.urls import is_followable, normalise_url
from tests.support import FIXTURE_SEED_HOST, fixture_crawl, pack_config

LEGACY = json.loads((Path(__file__).parent / "fixtures" / "legacy_expected.json").read_text(encoding="utf-8"))
PACK_PAGE_TYPES = {"https://www.mintabutor.hu/termek/szek": "product"}


@pytest.fixture(scope="module")
def extracts():
    config = pack_config()
    values, errors = run_checks(CHECKS, fixture_crawl(config), config)
    assert errors == {}
    return values


def only(name):
    return {check: check == name for check in CHECKS}


def by_email(entries):
    return sorted(entries, key=lambda entry: entry["email"])


def followable_links(links, config):
    normalised = (normalise_url(link, config.crawl) for link in links)
    return [link for link in normalised if link and is_followable(link, FIXTURE_SEED_HOST, config.crawl)]


def test_pages_parse_like_legacy_with_the_pack_config():
    config = pack_config()
    for page, legacy in zip(fixture_crawl(config).pages, LEGACY["pages"], strict=True):
        assert page.url == legacy["url"]
        assert page.page_type == PACK_PAGE_TYPES.get(page.url, legacy["page_type"])
        assert sorted(page.emails) == legacy["emails"]
        assert followable_links(page.links, config) == legacy["links"]
        assert page.parsed_text == legacy["text"]
        assert page_phones(page.raw_html) == legacy["phones"]


@pytest.mark.parametrize(
    ("name", "legacy_name"),
    [
        ("webshop.engine", "webshop_engine"),
        ("hu.company_info", "company_info"),
        ("page_content", "page_content"),
        ("hu.phones", "phones"),
        ("social_links", "social_links"),
    ],
)
def test_check_output_matches_legacy(extracts, name, legacy_name):
    assert extracts[name] == LEGACY["extracts"][legacy_name]


@pytest.mark.parametrize("name", ["contacts", "generic_contacts"])
def test_contacts_match_legacy(extracts, name):
    assert by_email(extracts[name]) == LEGACY["extracts"][name]


def test_tax_number_on_a_product_page_is_still_found():
    config = pack_config()
    crawl = fixture_crawl(config)
    product = parse_page(
        "https://www.mintabutor.hu/termek/asztal",
        1,
        "<p>Forgalmazó: Asztal Bt. Adószám: 12345676-2-42</p>",
        datetime(2026, 1, 1, tzinfo=UTC),
        config,
    )
    assert product.page_type == "product"
    values, _ = run_checks(
        HU_CHECKS, CrawlResult(pages=[crawl.pages[0], product]), pack_config({"checks": only("hu.company_info")})
    )
    assert values["hu.company_info"] == {"tax_number": "12345676-2-42", "company_name": "Asztal Bt."}


def test_product_and_other_pages_keep_crawl_order():
    config = pack_config()
    when = datetime(2026, 1, 1, tzinfo=UTC)
    first = parse_page("https://x.hu/termek/a", 1, "<p>Adószám: 12345676-2-42</p>", when, config)
    second = parse_page("https://x.hu/valami", 1, "<p>Adószám: 87654325-1-13</p>", when, config)
    assert (first.page_type, second.page_type) == ("product", "other")
    values, _ = run_checks(
        HU_CHECKS, CrawlResult(pages=[first, second]), pack_config({"checks": only("hu.company_info")})
    )
    assert values["hu.company_info"]["tax_number"] == "12345676-2-42"


def test_contacts_check_declares_named_and_generic_keys():
    config = pack_config({"checks": only("contacts")})
    values, _ = run_checks(CHECKS, fixture_crawl(config), config)
    assert set(values) == {"contacts", "generic_contacts"}
    assert CHECKS["contacts"].extract_keys == ("contacts", "generic_contacts")


def test_only_enabled_checks_run():
    config = pack_config({"checks": only("hu.phones")})
    values, _ = run_checks(CHECKS, fixture_crawl(config), config)
    assert set(values) == {"hu.phones"}


def test_registries_are_split_by_pack_and_core_is_the_default():
    assert set(CORE_CHECKS) == {"contacts", "page_content", "social_links"} == set(DEFAULT_CHECKS)
    assert set(HU_CHECKS) == {"hu.company_info", "hu.phones"}
    assert set(WEBSHOP_CHECKS) == {"webshop.engine"}
    assert set(CHECKS) == set(CORE_CHECKS) | set(HU_CHECKS) | set(WEBSHOP_CHECKS)


def test_merge_rejects_duplicate_names_and_keys():
    with pytest.raises(ValueError, match="registered twice"):
        merge_registries(CORE_CHECKS, CORE_CHECKS)
    clash = {"other_contacts": single_extract("contacts", webshop_engine)}
    with pytest.raises(ValueError, match="extract keys declared twice: contacts"):
        merge_registries(CORE_CHECKS, clash)


def explode(crawl, config):
    raise RuntimeError("boom")


def undeclared(crawl, config):
    return {"declared": "kept", "sneaky": "dropped", "empty": None}


def test_failing_check_is_recorded_per_declared_key_without_stopping_others():
    registry = {
        "contacts": Check(extract_keys=("contacts", "generic_contacts"), extract=explode),
        "hu.phones": Check(extract_keys=("declared", "empty"), extract=undeclared),
        "webshop.engine": WEBSHOP_CHECKS["webshop.engine"],
    }
    config = pack_config()
    values, errors = run_checks(registry, fixture_crawl(config), config)
    assert errors == {"contacts": "boom", "generic_contacts": "boom"}
    assert values == {"declared": "kept", "webshop.engine": "shoprenter"}


@pytest.mark.parametrize(
    ("html", "expected"),
    [
        ('<script src="https://cdn.shopify.com/x.js"></script>', "shopify"),
        ("<p>/wp-content/</p>", "wordpress"),
        ("<p>Powered by UNAS</p>", "unas"),
        ("<p>plain</p>", None),
    ],
)
def test_webshop_engine_markers(html, expected):
    config = pack_config()
    crawl = CrawlResult(pages=[parse_page("https://x.hu/", 0, html, datetime(2026, 1, 1, tzinfo=UTC), config)])
    assert webshop_engine(crawl, config) == expected


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Adószám: 12345676-2-42", "12345676-2-42"),
        ("Adószám: 12345676 2 42", "12345676-2-42"),
        ("Adószám: 12345676242", "12345676-2-42"),
        ("Adószám: 12345678-2-42", None),
        ("Adószám: 12345676-9-42", None),
        ("Adószám: 12345676-2-21", None),
        ("Adószám: 00000000-1-42", None),
        ("Rendelés: 112345676-2-42", None),
    ],
)
def test_hu_tax_number_validation(text, expected):
    assert find_tax_number(text) == expected


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Cg. 01-09-123456", "01-09-123456"),
        ("Cg. 21-09-123456", None),
        ("Cg. 01-24-123456", None),
        ("Cg. 01-09-000000", None),
        ("Cg. 01-09-1234567", None),
    ],
)
def test_hu_registration_number_validation(text, expected):
    assert find_reg_number(text) == expected


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("+36 30 123 4567", "+36301234567"),
        ("06 1 234 5678", "+3612345678"),
        ("06-20-111-2222", "+36201112222"),
        ("06 99 123 456", "+3699123456"),
        ("06 99 123 45", None),
        ("06 30 123 456", None),
        ("06 0 123 4567", None),
    ],
)
def test_hu_phone_canonicalisation(raw, expected):
    assert canonical_phone(raw) == expected
