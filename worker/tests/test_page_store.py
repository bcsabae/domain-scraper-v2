import gzip
import json

from intel_framework import CrawlResult, evaluate_signals, load_pages, parse_signals, write_pages
from tests.pack import pack_signals
from tests.support import fixture_crawl, pack_config


def test_round_trip_restores_every_page_exactly(tmp_path):
    crawl = fixture_crawl(pack_config())
    path = tmp_path / "pages.jsonl.gz"
    size = write_pages(crawl, path)
    assert size == path.stat().st_size > 0
    assert path.read_bytes()[:2] == b"\x1f\x8b"
    assert load_pages(path) == crawl


def test_one_json_object_per_page(tmp_path):
    crawl = fixture_crawl(pack_config())
    path = tmp_path / "pages.jsonl.gz"
    write_pages(crawl, path)
    lines = gzip.decompress(path.read_bytes()).decode("utf-8").splitlines()
    records = [json.loads(line) for line in lines]
    assert len(records) == len(crawl.pages)
    assert set(records[0]) == {"url", "depth", "page_type", "fetched_at", "links", "emails", "html", "text"}
    assert records[2]["page_type"] == "imprint"


def test_signals_on_loaded_pages_equal_live_signals(tmp_path):
    crawl = fixture_crawl(pack_config())
    signals = parse_signals(pack_signals())
    path = tmp_path / "pages.jsonl.gz"
    write_pages(crawl, path)
    assert evaluate_signals(load_pages(path), signals) == evaluate_signals(crawl, signals)


def test_empty_crawl_round_trips(tmp_path):
    path = tmp_path / "pages.jsonl.gz"
    write_pages(CrawlResult(), path)
    assert load_pages(path) == CrawlResult()
