import socket
import time

import pytest

from crawl_engine import (
    evaluate_signals,
    fetching,
    load_pages,
    parse_signals,
    run_crawl_isolated,
)
from crawl_engine.browser import navigate, open_page
from crawl_engine.fetching import (
    BROWSER_START_SECONDS,
    FetchError,
    browser_deadline_seconds,
    fetch_playwright,
    fetch_playwright_isolated,
)
from crawl_engine.job import run_crawl_job
from net_guard.guard_proxy import DestinationRefused, GuardProxy
from tests import isolation_targets
from tests.pack import pack_profile, pack_signals
from tests.support import (
    ALLOW_LOCAL,
    OBJECT_PREFIX,
    PUBLIC_ANY_PORT,
    PUBLIC_IP,
    Route,
    fixed,
    jpeg_size,
    pack_config,
    port_of,
    rebinding,
    running_site,
    shop_routes,
    site_route,
    target,
)

pytestmark = pytest.mark.browser

CAMPAIGN_PROFILE = {"crawl": {"request_delay_ms": [0, 0], "max_pages": 20}}
CRAWL = pack_config().crawl


TEST_BROWSER_START_SECONDS = 2
PROCESS_SLACK_SECONDS = 5


def run_job(url, tmp_path, profile=CAMPAIGN_PROFILE, policy=ALLOW_LOCAL, browser_start_seconds=BROWSER_START_SECONDS):
    context = {"default": pack_profile(), "profile": profile, "secret_refs": {}}
    return run_crawl_job(url, context, {}, pack_signals(), tmp_path, OBJECT_PREFIX, policy, browser_start_seconds)


@pytest.fixture(scope="module")
def shop_run(tmp_path_factory):
    output_dir = tmp_path_factory.mktemp("shop-run")
    with running_site(shop_routes()) as url:
        yield url, output_dir, run_job(url, output_dir)


def test_pack_crawl_status_and_pages(shop_run):
    _, _, outcome = shop_run
    assert outcome.status == "done", outcome.error
    assert outcome.error is None
    assert outcome.stats.page_types == {"home": 1, "contact": 1, "imprint": 1, "product": 1, "other": 2}
    assert outcome.stats.check_errors == {}
    assert outcome.started_at < outcome.finished_at


def test_pack_crawl_signals(shop_run):
    _, _, outcome = shop_run
    expected_true = {
        "has_google_tagmanager",
        "has_fb_pixel",
        "seo_has_title",
        "seo_has_description",
        "seo_has_canonical",
        "seo_has_og",
        "seo_has_schema",
        "legal_has_fogyasztobarat",
        "has_webshop_cart",
    }
    assert {name for name, hit in outcome.signals.items() if hit} == expected_true
    assert len(outcome.signals) == 17


def test_pack_crawl_extracts_and_facts(shop_run):
    _, _, outcome = shop_run
    assert outcome.extracts["hu.company_info"] == {
        "tax_number": "12345676-2-42",
        "registration_number": "01-09-123456",
        "company_name": "Minta Kereskedelmi Kft.",
    }
    assert outcome.extracts["webshop.engine"] == "shoprenter"
    assert [entry["phone"] for entry in outcome.extracts["hu.phones"]] == [
        "+36301234567",
        "+3612345678",
        "+3612345679",
        "+36201112222",
    ]
    assert [entry["email"] for entry in outcome.extracts["contacts"]] == ["kovacs.janos@mintabutor.hu"]
    assert {entry["email"] for entry in outcome.extracts["generic_contacts"]} == {
        "info@mintabutor.hu",
        "Iroda@MintaButor.hu",
    }
    assert set(outcome.extracts["social_links"]) == {"facebook", "instagram", "linkedin"}
    assert set(outcome.extracts["page_content"]) == {"home", "contact", "imprint"}
    assert outcome.facts == {
        "tax_no": "12345676-2-42",
        "reg_no": "01-09-123456",
        "legal_name": "Minta Kereskedelmi Kft.",
        "webshop_engine": "shoprenter",
    }


def test_pack_crawl_stores_pages_for_backfill(shop_run):
    _, output_dir, outcome = shop_run
    assert outcome.raw_path == f"{OBJECT_PREFIX}/pages.jsonl.gz"
    raw = outcome.local_file(outcome.raw_path)
    assert raw == output_dir / "pages.jsonl.gz"
    assert outcome.raw_bytes == raw.stat().st_size
    stored = load_pages(raw)
    assert len(stored.pages) == 6
    assert evaluate_signals(stored, parse_signals(pack_signals())) == outcome.signals


def test_pack_crawl_takes_viewport_jpeg_screenshots(shop_run):
    url, output_dir, outcome = shop_run
    assert [(s.kind, s.url, s.path) for s in outcome.screenshots] == [
        ("home", url + "/", f"{OBJECT_PREFIX}/home.jpg"),
        ("product", url + "/termek/szek", f"{OBJECT_PREFIX}/product.jpg"),
    ]
    for screenshot in outcome.screenshots:
        local = outcome.local_file(screenshot.path)
        assert local == output_dir / f"{screenshot.kind}.jpg"
        assert jpeg_size(local.read_bytes()) == (1280, 800) == (screenshot.w, screenshot.h)
    assert [u.object_name for u in outcome.uploads()] == [
        f"{OBJECT_PREFIX}/pages.jsonl.gz",
        f"{OBJECT_PREFIX}/home.jpg",
        f"{OBJECT_PREFIX}/product.jpg",
    ]
    assert outcome.stats.screenshot_errors == []
    assert outcome.stats.screenshots_missing == []


def test_missing_screenshot_kind_is_recorded(serve_site, tmp_path):
    url = serve_site({"/": site_route("kosar.html")})
    profile = {"crawl": {**CAMPAIGN_PROFILE["crawl"], "screenshots": ["home", "product"]}}
    outcome = run_job(url, tmp_path, profile)
    assert [s.kind for s in outcome.screenshots] == ["home"]
    assert outcome.stats.screenshots_missing == ["product"]


def test_screenshot_failure_is_recorded_without_failing_the_run(serve_site, tmp_path):
    url = serve_site({"/": site_route("wedged.html")})
    crawl = {**CAMPAIGN_PROFILE["crawl"], "fetch_strategy": "httpx", "request_timeout": 1, "page_load_wait": "load"}
    outcome = run_job(url, tmp_path, {"crawl": crawl})
    assert outcome.status == "done"
    assert outcome.screenshots == []
    assert [(error.kind, error.url) for error in outcome.stats.screenshot_errors] == [("home", url + "/")]


def test_wedged_page_is_killed_within_its_deadline_and_recorded(serve_site, tmp_path):
    url = serve_site({"/": site_route("wedged.html")})
    profile = {"crawl": {**CAMPAIGN_PROFILE["crawl"], "page_load_wait": "commit", "request_timeout": 1}}
    deadline = browser_deadline_seconds(pack_config(profile).crawl, TEST_BROWSER_START_SECONDS)
    started = time.monotonic()
    outcome = run_job(url, tmp_path, profile, browser_start_seconds=TEST_BROWSER_START_SECONDS)
    assert time.monotonic() - started < deadline + PROCESS_SLACK_SECONDS
    assert outcome.status == "empty"
    assert [f.reason for f in outcome.stats.failed_pages] == ["playwright timed out"]


def test_run_deadline_kills_the_whole_run(serve_site, tmp_path):
    url = serve_site({"/": Route(body='<a href="/a">a</a><a href="/b">b</a>'), "/a": Route(body="a", delay_seconds=1)})
    profile = {"crawl": {"fetch_strategy": "httpx", "request_delay_ms": [3000, 3000], "run_deadline_seconds": 2}}
    started = time.monotonic()
    outcome = run_job(url, tmp_path, profile)
    assert time.monotonic() - started < 15
    assert outcome.status == "failed"
    assert outcome.error == "run_deadline_exceeded"
    assert outcome.raw_path is None
    assert outcome.uploads() == []
    assert outcome.config["engine"]["crawl"]["run_deadline_seconds"] == 2


def test_crashed_run_is_failed(serve_site, tmp_path):
    url = serve_site({"/": site_route("kosar.html")})
    config = pack_config({"crawl": {"fetch_strategy": "httpx", "request_delay_ms": [0, 0], "screenshots": []}})
    registry = {"hu.phones": isolation_targets.CRASHING_CHECK}
    outcome = run_crawl_isolated(target(url, tmp_path), config, parse_signals(pack_signals()), registry, ALLOW_LOCAL)
    assert outcome.status == "failed"
    assert outcome.error == "run_crashed: run_crawl exited with code 3"


def test_default_policy_blocks_local_site_in_browser(shop_site):
    with pytest.raises(FetchError, match=r"^blocked_address: 127\.0\.0\.1$"):
        fetch_playwright_isolated(shop_site + "/", CRAWL, PUBLIC_ANY_PORT)


def test_browser_redirect_to_blocked_address_is_refused(serve_site, fake_dns, outbound_connections):
    internal = serve_site({"/": Route(body="<p>internal</p>")})
    entry = serve_site({"/": Route(body="", status=302, location=f"http://localhost:{port_of(internal)}/")})
    fake_dns({"shop.example": fixed(PUBLIC_IP), "localhost": fixed("127.0.0.1")})
    with pytest.raises(DestinationRefused, match="blocked_address: localhost"):
        fetch_playwright(f"http://shop.example:{port_of(entry)}/", CRAWL, PUBLIC_ANY_PORT)
    assert (PUBLIC_IP, port_of(entry)) in outbound_connections
    assert all(address == PUBLIC_IP for address, _ in outbound_connections)


def test_browser_dns_rebinding_cannot_reach_loopback(serve_site, fake_dns, outbound_connections):
    site = serve_site({"/": Route(body="<p>public answer</p>")})
    fake_dns({"rebind.example": rebinding(PUBLIC_IP, "127.0.0.1")})
    fetched = fetch_playwright(f"http://rebind.example:{port_of(site)}/", CRAWL, PUBLIC_ANY_PORT)
    assert "public answer" in fetched.html
    assert outbound_connections
    assert all(address == PUBLIC_IP for address, _ in outbound_connections)


def test_blocked_subresources_do_not_fail_the_page(serve_site, fake_dns, outbound_connections):
    body = (
        '<p>shop</p><script src="http://dead-tracker.invalid/x.js"></script>'
        '<img src="http://localhost:9/x.png"><iframe src="http://localhost:9/frame"></iframe>'
    )
    site = serve_site({"/": Route(body=body)})
    fake_dns({"shop.example": fixed(PUBLIC_IP), "localhost": fixed("127.0.0.1")})
    fetched = fetch_playwright(f"http://shop.example:{port_of(site)}/", CRAWL, PUBLIC_ANY_PORT)
    assert "<p>shop</p>" in fetched.html
    assert outbound_connections == [(PUBLIC_IP, port_of(site))] * len(outbound_connections)
    assert all(port != 9 for _, port in outbound_connections)


def test_browser_chains_through_an_upstream_proxy(serve_site):
    site = serve_site({"/": Route(body="<p>chained</p>")})
    with GuardProxy(ALLOW_LOCAL, None, 5) as upstream:
        crawl = pack_config({"crawl": {"proxy_url": upstream.url}}).crawl
        assert "<p>chained</p>" in fetch_playwright(site + "/", crawl, ALLOW_LOCAL).html


def test_unreachable_upstream_proxy_fails_the_fetch(serve_site):
    site = serve_site({"/": Route(body="<p>never</p>")})
    with GuardProxy(ALLOW_LOCAL, None, 5) as closed:
        dead_proxy = closed.url
    crawl = pack_config({"crawl": {"proxy_url": dead_proxy}}).crawl
    with pytest.raises(DestinationRefused, match="unreachable"):
        fetch_playwright(site + "/", crawl, ALLOW_LOCAL)


def test_webrtc_sends_no_udp_to_internal_addresses(serve_site, fake_dns):
    listener = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    listener.bind(("127.0.0.1", 0))
    listener.settimeout(3)
    stun = f"stun:127.0.0.1:{listener.getsockname()[1]}"
    script = (
        f"<script>const pc = new RTCPeerConnection({{iceServers: [{{urls: '{stun}'}}]}});"
        "pc.createDataChannel('x'); pc.createOffer().then(o => pc.setLocalDescription(o));</script>"
    )
    site = serve_site({"/": Route(body="<p>rtc</p>" + script)})
    fake_dns({"shop.example": fixed(PUBLIC_IP)})
    with listener, open_page(CRAWL, PUBLIC_ANY_PORT) as (page, guard):
        navigate(page, guard, f"http://shop.example:{port_of(site)}/", CRAWL)
        assert page.evaluate("typeof RTCPeerConnection") == "function"
        with pytest.raises(TimeoutError):
            listener.recvfrom(2048)


def test_browser_side_channels_reach_nothing_internal(serve_site, fake_dns):
    hits = []
    internal = serve_site({"/": Route(body="internal")}, hits)
    port = port_of(internal)
    targets = [f"http://{host}:{port}" for host in ("127.0.0.1", "2130706433", "0x7f000001", "[::1]", "localhost")]
    script = (
        "<script>"
        f"for (const base of {targets!r}) {{"
        "  fetch(base + '/fetch', {mode: 'no-cors'}).catch(() => null);"
        "  navigator.sendBeacon(base + '/beacon', 'x');"
        "  try { new WebSocket(base.replace('http', 'ws') + '/socket'); } catch (e) {}"
        "}"
        "</script>"
    )
    prefetch = "".join(f'<link rel="prefetch" href="{base}/prefetch">' for base in targets)
    site = serve_site({"/": Route(body=f"<html><head>{prefetch}</head><body><p>page</p>{script}</body></html>")})
    fake_dns({"shop.example": fixed(PUBLIC_IP), "localhost": fixed("127.0.0.1")})
    with open_page(CRAWL, PUBLIC_ANY_PORT) as (page, guard):
        navigate(page, guard, f"http://shop.example:{port_of(site)}/", CRAWL)
        page.wait_for_timeout(2000)
    assert hits == []


SMALL_BODY_LIMIT = 2000


def test_a_page_over_the_body_limit_fails(serve_site, monkeypatch):
    monkeypatch.setattr(fetching, "MAX_BODY_BYTES", SMALL_BODY_LIMIT)
    site = serve_site({"/": Route(body="<p>" + "x" * 3 * SMALL_BODY_LIMIT + "</p>")})
    with pytest.raises(FetchError, match=f"page content over {SMALL_BODY_LIMIT} bytes"):
        fetch_playwright(site + "/", CRAWL, ALLOW_LOCAL)


def test_iframes_that_would_exceed_the_body_limit_are_left_out(serve_site, monkeypatch):
    monkeypatch.setattr(fetching, "MAX_BODY_BYTES", SMALL_BODY_LIMIT)
    routes = {
        "/": Route(body='<p>main</p><iframe src="/big"></iframe><iframe src="/small"></iframe>'),
        "/big": Route(body="<p>" + "y" * SMALL_BODY_LIMIT + "</p>"),
        "/small": Route(body="<p>small frame</p>"),
    }
    html = fetch_playwright(serve_site(routes) + "/", CRAWL, ALLOW_LOCAL).html
    assert "<p>main</p>" in html
    assert "small frame" in html
    assert "yyyy" not in html
    assert len(html.encode()) <= SMALL_BODY_LIMIT
