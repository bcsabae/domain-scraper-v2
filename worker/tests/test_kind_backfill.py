from __future__ import annotations

import gzip
from pathlib import Path

import pytest

from crawl_engine import RawFileTooLarge, write_pages
from outreach_worker.handlers import JobCancelled, JobFailure
from outreach_worker.kinds import stored_crawl
from outreach_worker.kinds.backfill import backfill
from tests.kind_fakes import handler_control
from tests.support import fixture_crawl, pack_config
from tests.worker_fakes import FakeApi, make_job

RAW_PATH = "ws/job/pages.jsonl.gz"
RUN_ID = "4b0d7c1e-0000-4000-8000-0000000000cc"


def signal(value="Minta Kereskedelmi", kind="contains", target="text", **overrides) -> dict:
    return {
        "id": "sig-1",
        "name": "mentions_minta",
        "field_key": "mentions_minta",
        "kind": kind,
        "value": value,
        "target": target,
        "fails_run": False,
    } | overrides


def backfill_job(signal_value: dict | None, crawl_run: dict | None):
    return make_job(
        "backfill",
        payload={"signal_id": "sig-1", "crawl_run_id": RUN_ID},
        context={"signal": signal_value, "crawl_run": crawl_run},
    )


@pytest.fixture
def stored_pages(tmp_path) -> bytes:
    path = tmp_path / "source.gz"
    write_pages(fixture_crawl(pack_config()), path)
    return path.read_bytes()


@pytest.fixture
def api(stored_pages) -> FakeApi:
    return FakeApi(objects={RAW_PATH: stored_pages})


def run(api: FakeApi, job, work_dir: Path) -> dict:
    return backfill(job, handler_control(api, work_dir))


@pytest.mark.parametrize(
    ("definition", "matched"),
    [
        (signal(), True),
        (signal(value="Nincs ilyen szöveg"), False),
        (signal(kind="contains_any", value=["nincs", "Minta Kereskedelmi"]), True),
        (signal(kind="pattern", value=r"kos[aá]rba", target="html"), True),
        (signal(value="<title>", target="text"), False),
    ],
)
def test_the_signal_is_evaluated_over_the_stored_pages(api, tmp_path, definition, matched):
    assert run(api, backfill_job(definition, {"id": RUN_ID, "raw_path": RAW_PATH}), tmp_path) == {"matched": matched}
    assert api.args_of("download") == [("crawls", RAW_PATH)]


@pytest.mark.parametrize(
    ("definition", "crawl_run", "reason"),
    [
        (None, {"id": RUN_ID, "raw_path": RAW_PATH}, "signal_not_found"),
        (signal(), None, "crawl_run_not_found"),
        (signal(), {"id": RUN_ID, "raw_path": None}, f"crawl_run_without_raw_file: {RUN_ID}"),
        (
            signal(),
            {"id": RUN_ID, "raw_path": "ws/other/pages.jsonl.gz"},
            "raw_file_not_found: ws/other/pages.jsonl.gz",
        ),
        (signal(kind="pattern", value="("), {"id": RUN_ID, "raw_path": RAW_PATH}, "invalid_signal"),
    ],
)
def test_missing_inputs_fail_without_retry(api, tmp_path, definition, crawl_run, reason):
    with pytest.raises(JobFailure) as failure:
        run(api, backfill_job(definition, crawl_run), tmp_path)
    assert failure.value.reason.startswith(reason)
    assert failure.value.retry is False


@pytest.mark.parametrize("content", [b"not gzip", gzip.compress(b"{broken json\n"), gzip.compress(b'{"url": "x"}\n')])
def test_an_unreadable_raw_file_fails_without_retry(tmp_path, content):
    api = FakeApi(objects={RAW_PATH: content})
    with pytest.raises(JobFailure, match=f"raw_file_unreadable: {RAW_PATH}") as failure:
        run(api, backfill_job(signal(), {"id": RUN_ID, "raw_path": RAW_PATH}), tmp_path)
    assert failure.value.retry is False


def test_a_raw_file_over_the_limit_fails_without_retry(tmp_path, monkeypatch):
    def too_large(path):
        raise RawFileTooLarge(1)

    monkeypatch.setattr(stored_crawl, "load_pages", too_large)
    api = FakeApi(objects={RAW_PATH: b"x"})
    with pytest.raises(JobFailure) as failure:
        run(api, backfill_job(signal(), {"id": RUN_ID, "raw_path": RAW_PATH}), tmp_path)
    assert (failure.value.reason, failure.value.retry) == ("raw_file_too_large: over 1 bytes", False)


def test_a_cancelled_backfill_reports_nothing(api, tmp_path):
    control = handler_control(api, tmp_path)
    control.cancelled.set()
    with pytest.raises(JobCancelled):
        backfill(backfill_job(signal(), {"id": RUN_ID, "raw_path": RAW_PATH}), control)
