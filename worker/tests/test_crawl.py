import threading
import time
from functools import partial

import pytest

from crawl_checks.registry import CHECKS
from crawl_engine import (
    BROWSER_START_SECONDS,
    JOB_CANCELLED,
    CrawlTarget,
    crawler,
    load_pages,
    parse_signals,
    run_crawl,
    run_deadline_seconds,
    runner,
)
from crawl_engine.crawler import CRAWL_RAW_BYTES_EXCEEDED, crawl
from crawl_engine.fetching import KILL_BUFFER_SECONDS, run_browser_isolated
from crawl_engine.isolation import IsolationTimeout
from crawl_engine.job import run_crawl_job
from tests.isolation_targets import sleep_then_return
from tests.pack import pack_profile, pack_signals
from tests.support import (
    ALLOW_LOCAL,
    NOT_FOUND_HTML,
    OBJECT_PREFIX,
    PUBLIC_ANY_PORT,
    Route,
    pack_config,
    site_route,
    target,
)

FAST_HTTPX = {"crawl": {"fetch_strategy": "httpx", "request_delay_ms": [0, 0], "screenshots": [], "max_pages": 20}}


def crawl_site(url, tmp_path, overrides=FAST_HTTPX, policy=ALLOW_LOCAL):
    return run_crawl(target(url, tmp_path), pack_config(overrides), parse_signals(pack_signals()), CHECKS, policy)


def stored_urls(tmp_path):
    return [page.url for page in load_pages(tmp_path / "pages.jsonl.gz").pages]


def test_httpx_crawl_of_shop_site(shop_site, tmp_path):
    outcome = crawl_site(shop_site, tmp_path)
    assert outcome.status == "done"
    assert outcome.error is None
    assert outcome.stats.pages == 5
    assert outcome.stats.page_types == {"home": 1, "contact": 1, "imprint": 1, "other": 1, "product": 1}
    assert [(f.url, f.reason) for f in outcome.stats.failed_pages] == [(shop_site + "/nincs-ilyen-oldal", "HTTP 404")]
    assert outcome.facts == {
        "tax_no": "12345676-2-42",
        "reg_no": "01-09-123456",
        "legal_name": "Minta Kereskedelmi Kft.",
        "webshop_engine": "shoprenter",
    }
    assert outcome.signals["has_webshop_cart"] is True
    assert outcome.signals["blocked_mediacenter"] is False
    assert len(stored_urls(tmp_path)) == 5


def test_outcome_names_storage_objects_and_their_local_files(shop_site, tmp_path):
    outcome = crawl_site(shop_site, tmp_path)
    assert outcome.raw_path == f"{OBJECT_PREFIX}/pages.jsonl.gz"
    assert outcome.local_file(outcome.raw_path) == tmp_path / "pages.jsonl.gz"
    assert [(u.local_path, u.object_name, u.content_type) for u in outcome.uploads()] == [
        (tmp_path / "pages.jsonl.gz", f"{OBJECT_PREFIX}/pages.jsonl.gz", "application/gzip")
    ]
    assert "output_dir" not in outcome.model_dump()


def test_links_are_filtered_by_the_frontier(serve_site, tmp_path):
    home = Route(
        body='<a href="/a">a</a><a href="https://elsewhere.example/b">b</a><a href="/c.pdf">c</a>'
        '<a href="mailto:x@y.hu">m</a><a href="/a#top">again</a>'
    )
    url = serve_site({"/": home, "/a": Route(body="<p>a</p>")})
    crawl_site(url, tmp_path)
    assert stored_urls(tmp_path) == [url + "/", url + "/a"]
    assert load_pages(tmp_path / "pages.jsonl.gz").pages[0].links == [
        url + "/a",
        "https://elsewhere.example/b",
        url + "/c.pdf",
        "mailto:x@y.hu",
        url + "/a#top",
    ]


def test_preferred_paths_are_crawled_first(shop_site, tmp_path):
    crawl_site(shop_site, tmp_path)
    assert stored_urls(tmp_path)[:3] == [shop_site + "/", shop_site + "/kapcsolat", shop_site + "/impresszum"]


def test_preferred_budget_reserves_pages_and_reports_skipped_candidates(shop_site, tmp_path):
    overrides = {"crawl": {**FAST_HTTPX["crawl"], "max_pages": 2, "preferred_budget": 1}}
    outcome = crawl_site(shop_site, tmp_path, overrides)
    assert outcome.stats.pages == 2
    assert outcome.stats.skipped_candidates == [shop_site + "/impresszum"]


def test_max_visits_per_path_limits_query_variants(serve_site, tmp_path):
    links = "".join(f'<a href="/lista?oldal={n}">{n}</a>' for n in range(5))
    url = serve_site({"/": Route(body=links), "/lista": Route(body="<p>lista</p>")})
    crawl_site(url, tmp_path)
    assert len([u for u in stored_urls(tmp_path) if "/lista" in u]) == 3


def test_fails_run_signal_fails_the_run_but_keeps_results(serve_site, tmp_path):
    blocked = "<html><body>mc_fantasztikus_wp_admin_cms_vedelem googletagmanager</body></html>"
    url = serve_site({"/": Route(body=blocked)})
    outcome = crawl_site(url, tmp_path)
    assert outcome.status == "failed"
    assert outcome.error == "blocked_by_signal: blocked_mediacenter"
    assert outcome.signals["blocked_mediacenter"] is True
    assert outcome.signals["has_google_tagmanager"] is True
    assert outcome.stats.pages == 1


def test_several_blocking_signals_are_listed(serve_site, tmp_path):
    signals = parse_signals(
        [
            {
                "id": "1",
                "name": "blocked_a",
                "field_key": "a",
                "kind": "contains",
                "value": "x",
                "target": "text",
                "fails_run": True,
            },
            {
                "id": "2",
                "name": "blocked_b",
                "field_key": "b",
                "kind": "contains_any",
                "value": ["y", "q"],
                "target": "text",
                "fails_run": True,
            },
        ]
    )
    url = serve_site({"/": Route(body="<p>x y</p>")})
    outcome = run_crawl(target(url, tmp_path), pack_config(FAST_HTTPX), signals, CHECKS, ALLOW_LOCAL)
    assert outcome.error == "blocked_by_signal: blocked_a, blocked_b"


def test_dead_site_is_empty(serve_site, tmp_path):
    url = serve_site({"/": Route(body=NOT_FOUND_HTML, status=404)})
    outcome = crawl_site(url, tmp_path)
    assert outcome.status == "empty"
    assert outcome.stats.pages == 0
    assert outcome.signals["seo_has_title"] is False
    assert outcome.extracts == {}
    assert stored_urls(tmp_path) == []


def test_default_policy_refuses_local_site(shop_site, tmp_path):
    outcome = crawl_site(shop_site, tmp_path, policy=PUBLIC_ANY_PORT)
    assert outcome.status == "empty"
    assert outcome.stats.failed_pages[0].reason == "blocked_address: 127.0.0.1"


def test_redirect_to_another_site_moves_the_seed(serve_site, tmp_path):
    home = Route(body='<a href="/kapcsolat">Kapcsolat</a>')
    moved_to = serve_site({"/": home, "/kapcsolat": site_route("kapcsolat.html")}).replace("127.0.0.1", "localhost")
    moved = serve_site({"/": Route(body="", status=301, location=moved_to + "/")})
    outcome = crawl_site(moved, tmp_path)
    assert stored_urls(tmp_path) == [moved_to + "/", moved_to + "/kapcsolat"]
    assert outcome.status == "done"


def test_recorded_config_holds_engine_signals_and_version(shop_site, tmp_path):
    outcome = crawl_site(shop_site, tmp_path)
    assert set(outcome.config) == {"engine", "signals", "worker_version"}
    assert outcome.config["worker_version"] == "0.1.0"
    assert outcome.config["engine"]["crawl"]["fetch_strategy"] == "httpx"
    assert [s["name"] for s in outcome.config["signals"]] == [s["name"] for s in pack_signals()]


def test_invalid_object_prefix_is_refused_before_crawling(shop_site, tmp_path):
    bad = CrawlTarget(url=shop_site, output_dir=tmp_path, object_prefix="../escape")
    with pytest.raises(ValueError, match="object prefix"):
        run_crawl(bad, pack_config(FAST_HTTPX), [], CHECKS, ALLOW_LOCAL)
    assert not (tmp_path / "pages.jsonl.gz").exists()


def deadline(**crawl):
    return run_deadline_seconds(pack_config({"crawl": crawl}))


def test_run_deadline_grows_with_pages_and_screenshot_kinds():
    assert deadline(max_pages=40) > deadline(max_pages=20)
    assert deadline(max_pages=20, screenshots=["home", "product"]) > deadline(max_pages=20, screenshots=["home"])
    assert deadline(max_pages=20, request_timeout=20) > deadline(max_pages=20, request_timeout=10)


SLOW_START_CRAWL = {"request_timeout": 1}
SLOW_START_SECONDS = 2
SLOW_TARGET_SECONDS = SLOW_START_CRAWL["request_timeout"] + KILL_BUFFER_SECONDS + 0.5


def test_a_slow_starting_browser_target_is_not_killed_before_its_start_allowance():
    crawl = pack_config({"crawl": SLOW_START_CRAWL}).crawl
    args = (SLOW_TARGET_SECONDS, "started late")
    assert run_browser_isolated(sleep_then_return, args, crawl, SLOW_START_SECONDS) == "started late"


def test_without_a_start_allowance_the_same_target_is_killed():
    crawl = pack_config({"crawl": SLOW_START_CRAWL}).crawl
    with pytest.raises(IsolationTimeout):
        run_browser_isolated(sleep_then_return, (SLOW_TARGET_SECONDS, "too late"), crawl, 0)


def test_explicit_run_deadline_wins():
    assert deadline(max_pages=50, run_deadline_seconds=42) == 42


def test_pages_over_the_crawl_raw_byte_budget_are_skipped_with_a_reason(serve_site):
    home = Route(body='<a href="/big">big</a><a href="/small">small</a>' + "x" * 100)
    url = serve_site({"/": home, "/big": Route(body="y" * 500), "/small": Route(body="<p>z</p>")})
    report = crawl(url + "/", pack_config(FAST_HTTPX), ALLOW_LOCAL, BROWSER_START_SECONDS, max_raw_bytes=300)
    assert [page.url for page in report.result.pages] == [url + "/", url + "/small"]
    assert [(page.url, page.reason) for page in report.skipped_pages] == [(url + "/big", CRAWL_RAW_BYTES_EXCEEDED)]
    assert report.raw_bytes == len(home.body) + len("<p>z</p>")


def test_skipped_pages_reach_the_crawl_stats(serve_site, tmp_path, monkeypatch):
    url = serve_site({"/": Route(body="<p>home</p>")})
    monkeypatch.setattr(runner, "crawl", partial(crawler.crawl, max_raw_bytes=1))
    outcome = crawl_site(url, tmp_path)
    assert outcome.status == "empty"
    assert [page.reason for page in outcome.stats.skipped_pages] == [CRAWL_RAW_BYTES_EXCEEDED]


def test_a_cancelled_isolated_crawl_fails_with_job_cancelled(serve_site, tmp_path):
    url = serve_site({"/": Route(body="<p>slow</p>", delay_seconds=30)})
    cancel = threading.Event()
    threading.Timer(1, cancel.set).start()
    started = time.monotonic()
    outcome = run_crawl_job(
        url,
        {"default": pack_profile(), "profile": FAST_HTTPX},
        {},
        [],
        tmp_path,
        OBJECT_PREFIX,
        ALLOW_LOCAL,
        cancelled=cancel.is_set,
    )
    assert time.monotonic() - started < 10
    assert (outcome.status, outcome.error) == ("failed", JOB_CANCELLED)
    assert outcome.raw_path is None
