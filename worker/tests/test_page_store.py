import gzip
import json

import pytest

from crawl_engine import (
    RAW_FILE_TOO_LARGE,
    CrawlResult,
    RawFileTooLarge,
    evaluate_signals,
    load_pages,
    parse_signals,
    write_pages,
)
from crawl_engine.page_store import MAX_CRAWL_RAW_BYTES, MAX_RAW_FILE_BYTES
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


def test_a_file_over_the_decompressed_limit_is_refused(tmp_path):
    crawl = fixture_crawl(pack_config())
    path = tmp_path / "pages.jsonl.gz"
    write_pages(crawl, path)
    size = len(gzip.decompress(path.read_bytes()))
    assert load_pages(path, max_bytes=size) == crawl
    with pytest.raises(RawFileTooLarge, match=f"^{RAW_FILE_TOO_LARGE}: over {size - 1} bytes$"):
        load_pages(path, max_bytes=size - 1)


def test_one_endless_line_is_never_read_whole(tmp_path):
    path = tmp_path / "pages.jsonl.gz"
    with gzip.open(path, "wb") as stream:
        stream.write(b"a" * (MAX_RAW_FILE_BYTES + 1))
    with pytest.raises(RawFileTooLarge):
        load_pages(path)


def test_the_raw_file_limit_leaves_room_for_a_full_crawl():
    assert MAX_RAW_FILE_BYTES >= 2 * MAX_CRAWL_RAW_BYTES
