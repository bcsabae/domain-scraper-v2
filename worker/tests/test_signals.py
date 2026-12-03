from datetime import UTC, datetime

import pytest

from crawl_engine import ConfigError, CrawlResult, Page, evaluate_signals, parse_signals
from crawl_engine.signals import blocking_signals
from tests.pack import pack_signals


def page(html: str, text: str) -> Page:
    return Page(
        url="https://example.com/",
        depth=0,
        page_type="home",
        raw_html=html,
        parsed_text=text,
        links=[],
        emails=[],
        fetched_at=datetime(2026, 1, 1, tzinfo=UTC),
    )


CRAWL = CrawlResult(pages=[page('<div class="Cart">Hello <b>World</b></div>', "Hello World")])


def signal(**overrides):
    base = {"id": "s1", "name": "sig", "field_key": "sig", "kind": "contains", "value": "Hello", "target": "html"}
    return {**base, **overrides}


def evaluate(**overrides) -> bool:
    return evaluate_signals(CRAWL, parse_signals([signal(**overrides)]))["sig"]


def test_contains_is_case_sensitive_substring():
    assert evaluate(value="Hello") is True
    assert evaluate(value="hello") is False


def test_contains_any_takes_a_list():
    assert evaluate(kind="contains_any", value=["nope", "World"]) is True
    assert evaluate(kind="contains_any", value=["nope", "world"]) is False


def test_pattern_is_case_insensitive_search():
    assert evaluate(kind="pattern", value=r"class=\"cart\"") is True
    assert evaluate(kind="pattern", value=r"^world") is False


def test_target_text_uses_visible_text_and_html_uses_markup():
    assert evaluate(value="Hello World", target="text") is True
    assert evaluate(value="Hello World", target="html") is False
    assert evaluate(value="<b>", target="html") is True
    assert evaluate(value="<b>", target="text") is False


def test_signals_span_all_pages():
    crawl = CrawlResult(pages=[page("<p>a</p>", "a"), page("<p>needle</p>", "needle")])
    assert evaluate_signals(crawl, parse_signals([signal(value="needle")])) == {"sig": True}


def test_a_pattern_never_spans_two_pages():
    crawl = CrawlResult(pages=[page("<p>kos</p>", "kos"), page("<p>ar</p>", "ar")])
    signals = parse_signals([signal(kind="pattern", value=r"kos</p>\s*<p>ar"), signal(name="one", value="<p>ar")])
    assert evaluate_signals(crawl, signals) == {"sig": False, "one": True}


def test_text_signals_match_on_any_page():
    crawl = CrawlResult(pages=[page("<p>x</p>", "first"), page("<p>y</p>", "second page")])
    assert evaluate_signals(crawl, parse_signals([signal(value="second", target="text")])) == {"sig": True}


def test_empty_crawl_matches_nothing():
    assert evaluate_signals(CrawlResult(), parse_signals([signal()])) == {"sig": False}


@pytest.mark.parametrize(
    "overrides",
    [
        {"kind": "contains_any", "value": "World"},
        {"kind": "contains_any", "value": []},
        {"kind": "contains_any", "value": ["ok", ""]},
        {"kind": "contains", "value": ["World"]},
        {"kind": "contains", "value": ""},
        {"kind": "pattern", "value": "("},
        {"kind": "regex"},
        {"target": "both"},
        {"fails_run": "yes"},
    ],
)
def test_invalid_signals_raise_config_error(overrides):
    with pytest.raises(ConfigError, match="invalid signal 'sig'"):
        parse_signals([signal(**overrides)])


def test_fails_run_signals_block_only_when_matched():
    signals = parse_signals(
        [
            signal(name="blocked_a", value="Hello", fails_run=True),
            signal(name="blocked_b", value="absent", fails_run=True),
            signal(name="plain", value="World"),
        ]
    )
    values = evaluate_signals(CRAWL, signals)
    assert values == {"blocked_a": True, "blocked_b": False, "plain": True}
    assert blocking_signals(signals, values) == ["blocked_a"]


def test_pack_signals_parse():
    signals = parse_signals(pack_signals())
    assert len(signals) == 17
    assert [s.name for s in signals if s.fails_run] == ["blocked_mediacenter"]
