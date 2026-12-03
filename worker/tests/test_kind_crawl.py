from __future__ import annotations

import logging
import uuid
from datetime import UTC, datetime
from pathlib import Path

import pytest

from crawl_engine import ConfigError, CrawlOutcome, FailedPage, load_pages
from net_guard import NetworkPolicy
from outreach_worker.errors import Invalid
from outreach_worker.handlers import JobCancelled, JobFailure
from outreach_worker.kinds.crawl import CrawlHandler
from tests.kind_fakes import handler_control
from tests.pack import pack_profile, pack_signals
from tests.support import ALLOW_LOCAL, PUBLIC_ANY_PORT
from tests.worker_fakes import FakeApi, make_job

WORKSPACE_ID = uuid.UUID("5b0d7c1e-0000-4000-8000-0000000000aa")
RUN_ID = "7a0d7c1e-0000-4000-8000-0000000000bb"
FAST_HTTPX = {"crawl": {"fetch_strategy": "httpx", "request_delay_ms": [0, 0], "screenshots": [], "max_pages": 20}}


def crawl_job(url: str, profile: dict | None = None, signals: list | None = None, secret_refs: dict | None = None):
    context = {
        "presence": {"id": str(uuid.uuid4()), "identifier": "mintabutor.hu", "url": url},
        "config": {"default": pack_profile(), "profile": profile or FAST_HTTPX, "secret_refs": secret_refs or {}},
        "signals": pack_signals() if signals is None else signals,
    }
    return make_job("crawl", payload={"identifier": "mintabutor.hu", "url": url}, context=context)


def prefix(job) -> str:
    return f"{WORKSPACE_ID}/{job.id}"


@pytest.fixture
def api() -> FakeApi:
    return FakeApi(rpc_results={"save_crawl_run": RUN_ID})


def saved_values(api: FakeApi) -> dict:
    [(name, args)] = api.args_of("rpc")
    assert name == "save_crawl_run"
    return args["p_values"]


def test_a_crawl_uploads_its_pages_saves_the_run_and_returns_stats(api, shop_site, tmp_path):
    job = crawl_job(shop_site)
    result = CrawlHandler(WORKSPACE_ID, ALLOW_LOCAL)(job, handler_control(api, tmp_path / "work"))

    raw_path = f"{prefix(job)}/pages.jsonl.gz"
    assert api.args_of("upload") == [("crawls", raw_path, "application/gzip")]
    (tmp_path / "copy.gz").write_bytes(api.uploaded[raw_path][0])
    assert len(load_pages(tmp_path / "copy.gz").pages) == 5

    [(name, args)] = api.args_of("rpc")
    assert (name, args["p_job_id"], args["p_worker"]) == ("save_crawl_run", str(job.id), "holder:1")
    values = args["p_values"]
    assert set(values) == {
        "status",
        "error",
        "signals",
        "facts",
        "extracts",
        "stats",
        "config",
        "raw_path",
        "raw_bytes",
        "screenshots",
        "started_at",
        "finished_at",
    }
    assert (values["status"], values["error"], values["raw_path"]) == ("done", None, raw_path)
    assert values["raw_bytes"] == len(api.uploaded[raw_path][0])
    assert values["facts"]["tax_no"] == "12345676-2-42"
    assert values["signals"]["has_webshop_cart"] is True
    assert values["screenshots"] == []
    datetime.fromisoformat(values["started_at"])
    assert result == {
        "crawl_run_id": RUN_ID,
        "status": "done",
        "pages": 5,
        "failed_pages": 1,
        "screenshots": 0,
        "uploaded_files": 1,
    }


def test_a_public_only_policy_never_reaches_a_private_address(api, serve_site, tmp_path):
    hits: list[str] = []
    url = serve_site({}, hits)
    CrawlHandler(WORKSPACE_ID, PUBLIC_ANY_PORT)(crawl_job(url), handler_control(api, tmp_path))
    values = saved_values(api)
    assert hits == []
    assert values["status"] == "empty"
    assert values["stats"]["failed_pages"][0]["reason"].startswith("blocked_address")


def fixed_outcome(output_dir: Path, object_prefix: str, **values) -> CrawlOutcome:
    now = datetime.now(UTC)
    fields = {"status": "done", "config": {}, "started_at": now, "finished_at": now, "output_dir": output_dir}
    return CrawlOutcome(**(fields | values))


class RecordingCrawl:
    def __init__(self, **outcome_values) -> None:
        self.calls: list[dict] = []
        self._values = outcome_values

    def __call__(self, url, context_config, secrets, signals, output_dir, object_prefix, policy, cancelled):
        self.calls.append(
            {
                "url": url,
                "config": context_config,
                "secrets": secrets,
                "signals": signals,
                "policy": policy,
                "object_prefix": object_prefix,
                "cancelled": cancelled,
            }
        )
        values = {
            key: value(object_prefix, output_dir) if callable(value) else value for key, value in self._values.items()
        }
        return fixed_outcome(output_dir, object_prefix, **values)


def with_screenshot(object_prefix: str, output_dir: Path) -> list[dict]:
    (output_dir / "home.jpg").write_bytes(b"\xff\xd8jpeg")
    return [{"url": "https://mintabutor.hu/", "kind": "home", "path": f"{object_prefix}/home.jpg", "w": 1280, "h": 800}]


def with_raw_file(object_prefix: str, output_dir: Path) -> str:
    (output_dir / "pages.jsonl.gz").write_bytes(b"\x1f\x8bpages")
    return f"{object_prefix}/pages.jsonl.gz"


def test_profile_secrets_are_read_and_passed_to_the_crawl(api, tmp_path):
    recorder = RecordingCrawl()
    api.secrets["ws:profile:proxy"] = "http://user:pass@proxy.example:8080"
    job = crawl_job("https://mintabutor.hu", secret_refs={"proxy_url": "ws:profile:proxy"})
    CrawlHandler(WORKSPACE_ID, crawl=recorder)(job, handler_control(api, tmp_path))
    [call] = recorder.calls
    assert call["secrets"] == {"proxy_url": "http://user:pass@proxy.example:8080"}
    assert call["url"] == "https://mintabutor.hu"
    assert set(call["config"]) == {"default", "profile"}
    assert call["policy"] == NetworkPolicy()
    assert call["object_prefix"] == prefix(job)


def test_the_crawl_sees_the_jobs_cancellation(api, tmp_path):
    recorder = RecordingCrawl()
    control = handler_control(api, tmp_path)
    CrawlHandler(WORKSPACE_ID, crawl=recorder)(crawl_job("https://mintabutor.hu"), control)
    is_cancelled = recorder.calls[0]["cancelled"]
    assert is_cancelled() is False
    control.cancelled.set()
    assert is_cancelled() is True


def test_each_crawl_logs_one_summary_line(api, tmp_path, caplog):
    caplog.set_level(logging.INFO)
    failed = [FailedPage(url="https://mintabutor.hu/x", depth=1, reason="http_500")]
    stats = {"pages": 4, "failed_pages": failed, "check_errors": {"hu.phones": "boom"}}
    job = crawl_job("https://mintabutor.hu")
    CrawlHandler(WORKSPACE_ID, crawl=RecordingCrawl(stats=stats))(job, handler_control(api, tmp_path))
    assert f"job {job.id} crawl done: 4 pages, 1 failed pages, 1 check errors" in caplog.messages


def test_screenshots_upload_as_jpeg_next_to_the_pages(api, tmp_path):
    crawl = RecordingCrawl(raw_path=with_raw_file, screenshots=with_screenshot)
    job = crawl_job("https://mintabutor.hu")
    CrawlHandler(WORKSPACE_ID, crawl=crawl)(job, handler_control(api, tmp_path))
    assert api.args_of("upload") == [
        ("crawls", f"{prefix(job)}/pages.jsonl.gz", "application/gzip"),
        ("crawls", f"{prefix(job)}/home.jpg", "image/jpeg"),
    ]
    assert api.uploaded[f"{prefix(job)}/home.jpg"] == (b"\xff\xd8jpeg", "image/jpeg")
    assert saved_values(api)["screenshots"][0]["path"] == f"{prefix(job)}/home.jpg"


def test_a_failed_run_is_still_saved_without_a_raw_file_and_completes(api, tmp_path):
    crawl = RecordingCrawl(status="failed", error="run_deadline_exceeded")
    result = CrawlHandler(WORKSPACE_ID, crawl=crawl)(crawl_job("https://mintabutor.hu"), handler_control(api, tmp_path))
    values = saved_values(api)
    assert (values["status"], values["error"], values["raw_path"], values["raw_bytes"]) == (
        "failed",
        "run_deadline_exceeded",
        None,
        None,
    )
    assert api.named("upload") == []
    assert result["status"] == "failed"


@pytest.mark.parametrize(
    ("profile", "signals", "reason"),
    [
        ({"crawl": {"fetch_strategy": "carrier_pigeon"}}, [], "invalid_config"),
        (
            FAST_HTTPX,
            [{"id": "s1", "name": "bad", "field_key": "bad", "kind": "pattern", "value": "(", "target": "html"}],
            "invalid_config: invalid signal 'bad'",
        ),
    ],
)
def test_a_bad_profile_or_signal_fails_without_retry_and_saves_nothing(api, tmp_path, profile, signals, reason):
    with pytest.raises(JobFailure) as failure:
        CrawlHandler(WORKSPACE_ID)(crawl_job("https://mintabutor.hu", profile, signals), handler_control(api, tmp_path))
    assert failure.value.retry is False
    assert failure.value.reason.startswith(reason)
    assert api.named("rpc") == []
    assert api.named("upload") == []


def test_a_config_error_raised_by_the_crawl_is_not_retried(api, tmp_path):
    def refuse(*args, **kwargs):
        raise ConfigError("unknown secret: api_key")

    with pytest.raises(JobFailure, match="invalid_config: unknown secret: api_key") as failure:
        CrawlHandler(WORKSPACE_ID, crawl=refuse)(crawl_job("https://mintabutor.hu"), handler_control(api, tmp_path))
    assert failure.value.retry is False


def test_a_missing_presence_fails_without_retry(api, tmp_path):
    job = make_job("crawl", context={"presence": None, "config": {}, "signals": []})
    with pytest.raises(JobFailure, match="presence_not_found") as failure:
        CrawlHandler(WORKSPACE_ID)(job, handler_control(api, tmp_path))
    assert failure.value.retry is False


def test_an_unavailable_profile_secret_fails_without_retry(api, tmp_path):
    recorder = RecordingCrawl()
    job = crawl_job("https://mintabutor.hu", secret_refs={"proxy_url": "ws:profile:gone"})
    with pytest.raises(JobFailure, match="secret_unavailable: proxy_url") as failure:
        CrawlHandler(WORKSPACE_ID, crawl=recorder)(job, handler_control(api, tmp_path))
    assert failure.value.retry is False
    assert recorder.calls == []


def test_a_job_cancelled_during_the_crawl_uploads_and_saves_nothing(api, tmp_path):
    control = handler_control(api, tmp_path)

    class CancellingCrawl(RecordingCrawl):
        def __call__(self, *args, **kwargs):
            control.cancelled.set()
            return super().__call__(*args, **kwargs)

    crawl = CancellingCrawl(raw_path=with_raw_file)
    with pytest.raises(JobCancelled):
        CrawlHandler(WORKSPACE_ID, crawl=crawl)(crawl_job("https://mintabutor.hu"), control)
    assert api.named("upload") == []
    assert api.named("rpc") == []


def test_a_job_cancelled_during_the_uploads_is_never_saved(api, tmp_path):
    control = handler_control(api, tmp_path)
    api.on_upload = control.cancelled.set
    crawl = RecordingCrawl(raw_path=with_raw_file, screenshots=with_screenshot)
    with pytest.raises(JobCancelled):
        CrawlHandler(WORKSPACE_ID, crawl=crawl)(crawl_job("https://mintabutor.hu"), control)
    assert len(api.named("upload")) == 1
    assert api.named("rpc") == []


def test_a_retry_after_a_saved_run_completes_from_it_without_crawling(api, tmp_path):
    recorder = RecordingCrawl(raw_path=with_raw_file)
    job = crawl_job("https://mintabutor.hu")
    saved = {"id": RUN_ID, "status": "done", "stats": {"pages": 7, "failed_pages": [{"url": "x", "depth": 1}]}}
    job = make_job("crawl", payload=job.payload, context=job.context | {"saved_run": saved})
    result = CrawlHandler(WORKSPACE_ID, crawl=recorder)(job, handler_control(api, tmp_path))
    assert result == {"crawl_run_id": RUN_ID, "status": "done", "pages": 7, "failed_pages": 1, "already_saved": True}
    assert recorder.calls == []
    assert api.calls == []


def test_a_refused_save_fails_without_retry(tmp_path):
    crawl = RecordingCrawl()
    api = FakeApi(rpc_results={"save_crawl_run": Invalid("invalid_raw_path", "elsewhere/pages.jsonl.gz")})
    with pytest.raises(JobFailure) as failure:
        CrawlHandler(WORKSPACE_ID, crawl=crawl)(crawl_job("https://mintabutor.hu"), handler_control(api, tmp_path))
    assert (failure.value.reason, failure.value.retry) == ("invalid_raw_path: elsewhere/pages.jsonl.gz", False)
