from __future__ import annotations

import os
import signal
import subprocess
import sys
import threading
import time
import uuid
from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest

from outreach_worker.app import EXIT_LOGIN_REJECTED, main
from outreach_worker.backoff import Backoff
from outreach_worker.client import CRAWL_BUCKET, ApiClient
from outreach_worker.errors import Forbidden
from outreach_worker.handlers import HandlerRegistry, JobFailure
from outreach_worker.health import HealthServer
from outreach_worker.lease import LeaseTiming
from outreach_worker.loop import LoopConfig, Worker
from outreach_worker.settings import MIN_LEASE_SECONDS
from tests.stack import Stack, StackUnavailable, Workspace, read_stack, sql, throwaway_workspace
from tests.worker_fakes import RunningWorker, wait_until

pytestmark = pytest.mark.integration

WORKER_DIR = Path(__file__).resolve().parents[1]
LEASE_SECONDS = 3
JWT_PREFIX = "eyJ"


@pytest.fixture(scope="session")
def stack() -> Stack:
    try:
        return read_stack()
    except StackUnavailable as error:
        pytest.fail(str(error), pytrace=False)


@pytest.fixture(scope="session")
def workspace(stack: Stack) -> Iterator[Workspace]:
    with throwaway_workspace(stack) as created:
        yield created


@pytest.fixture(scope="session")
def owner_api(workspace: Workspace) -> Iterator[ApiClient]:
    client = workspace.client(workspace.owner)
    yield client
    client.close()


@pytest.fixture(scope="session")
def worker_api(workspace: Workspace) -> Iterator[ApiClient]:
    client = workspace.client(workspace.worker)
    yield client
    client.close()


@pytest.fixture(autouse=True)
def empty_queue(stack: Stack, workspace: Workspace) -> Iterator[None]:
    yield
    sql(stack, "delete from core.jobs where workspace_id = %(id)s", {"id": workspace.id})
    sql(stack, "delete from core.companies where workspace_id = %(id)s", {"id": workspace.id})


def queue_crawls(owner_api: ApiClient, stack: Stack, count: int) -> list[uuid.UUID]:
    company_ids = []
    for _ in range(count):
        domain = f"https://shop-{uuid.uuid4().hex[:10]}.example"
        company_ids.append(
            owner_api.rpc(
                "upsert_company", {"p_values": {"name": domain}, "p_presences": [{"kind": "domain", "url": domain}]}
            )
        )
    assert owner_api.rpc("queue_crawl", {"p_company_ids": company_ids}) == count
    rows = sql(
        stack,
        "select id from core.jobs where company_id = any(%(ids)s::uuid[]) and kind = 'crawl' order by created_at",
        {"ids": company_ids},
    )
    return [row["id"] for row in rows]


def job_row(stack: Stack, job_id: uuid.UUID) -> dict:
    return sql(stack, "select * from core.jobs where id = %(id)s", {"id": job_id})[0]


def reclaim(stack: Stack) -> None:
    sql(stack, "select private.reclaim_expired_jobs()")


def reclaim_and_park(stack: Stack, job_id: uuid.UUID) -> None:
    sql(
        stack,
        f"""
        begin;
        update core.jobs set locked_until = now() - interval '1 second' where id = '{job_id}';
        select private.reclaim_expired_jobs();
        update core.jobs set run_after = now() + interval '1 hour' where id = '{job_id}';
        commit;
        """,
    )


def build_worker(workspace: Workspace, tmp_path: Path, handlers: dict, limits: dict, name: str) -> Worker:
    config = LoopConfig(
        worker=name,
        limits=limits,
        timing=LeaseTiming(LEASE_SECONDS, LEASE_SECONDS / 3, LEASE_SECONDS / 6),
        poll_seconds=0.2,
        shutdown_grace_seconds=2,
        work_root=tmp_path,
        claim_backoff=Backoff(0.2, 1),
        report_backoff=Backoff(0.2, 1),
    )
    api = workspace.client(workspace.worker)
    return Worker(api, api, HandlerRegistry(handlers), config)


def start_process(workspace: Workspace, tmp_path: Path, name: str, **overrides: str) -> subprocess.Popen:
    environment = workspace.worker_environment(
        WORKER_NAME=name,
        WORKER_KINDS="crawl",
        LEASE_SECONDS=str(MIN_LEASE_SECONDS),
        POLL_SECONDS="0.2",
        HEALTH_PORT="0",
        WORK_DIR=str(tmp_path),
        **overrides,
    )
    environment |= {"PATH": os.environ["PATH"], "PYTHONPATH": str(WORKER_DIR)}
    return subprocess.Popen(
        [sys.executable, "-m", "tests.worker_process"],
        cwd=WORKER_DIR,
        env=environment,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )


def assert_no_secrets(log: str, workspace: Workspace) -> None:
    assert "job" in log
    assert workspace.worker.password not in log
    assert JWT_PREFIX not in log


def held_by(stack: Stack, job_id: uuid.UUID, name: str) -> bool:
    row = job_row(stack, job_id)
    return row["status"] == "running" and (row["locked_by"] or "").startswith(f"{name}:")


def test_a_crashed_workers_job_is_reclaimed_after_the_lease_and_finished_by_another(
    stack, workspace, owner_api, tmp_path
):
    [job_id] = queue_crawls(owner_api, stack, 1)
    process = start_process(workspace, tmp_path, "crashing")
    try:
        wait_until(lambda: held_by(stack, job_id, "crashing"), timeout=20, interval=0.1)
    finally:
        process.kill()
        process.wait(10)
    assert_no_secrets(process.stderr.read().decode(), workspace)
    sql(stack, "update core.jobs set locked_until = now() - interval '1 second' where id = %(id)s", {"id": job_id})
    reclaim(stack)
    reclaimed = job_row(stack, job_id)
    assert (reclaimed["status"], reclaimed["last_error"], reclaimed["attempts"]) == ("queued", "lease_expired", 1)

    worker = build_worker(
        workspace, tmp_path, {"crawl": lambda job, control: {"rescued": True}}, {"crawl": 1}, "rescuer"
    )
    with RunningWorker(worker):
        wait_until(lambda: job_row(stack, job_id)["status"] == "done", timeout=10)
    finished = job_row(stack, job_id)
    assert finished["attempts"] == 2
    assert finished["result"] == {"rescued": True}


def test_no_more_than_the_limit_of_jobs_run_at_once(stack, workspace, owner_api, tmp_path):
    job_ids = queue_crawls(owner_api, stack, 5)
    lock = threading.Lock()
    current, handler_peak = [0], [0]
    database_peak = [0]
    sampling = threading.Event()

    def handler(job, control):
        with lock:
            current[0] += 1
            handler_peak[0] = max(handler_peak[0], current[0])
        time.sleep(0.8)
        with lock:
            current[0] -= 1
        return {}

    def sample() -> None:
        while not sampling.is_set():
            rows = sql(
                stack,
                "select count(*) as n from core.jobs where workspace_id = %(id)s and status = 'running'",
                {"id": workspace.id},
            )
            database_peak[0] = max(database_peak[0], rows[0]["n"])
            time.sleep(0.05)

    sampler = threading.Thread(target=sample, daemon=True)
    sampler.start()
    worker = build_worker(workspace, tmp_path, {"crawl": handler}, {"crawl": 2}, "limited")
    with RunningWorker(worker):
        wait_until(lambda: all(job_row(stack, job_id)["status"] == "done" for job_id in job_ids), timeout=20)
    sampling.set()
    sampler.join(5)
    assert handler_peak[0] == 2
    assert database_peak[0] == 2


def test_a_job_longer_than_the_lease_stays_held_by_renewal(stack, workspace, owner_api, tmp_path):
    [job_id] = queue_crawls(owner_api, stack, 1)
    worker = build_worker(
        workspace,
        tmp_path,
        {"crawl": lambda job, control: time.sleep(LEASE_SECONDS * 2.5) or {"long": True}},
        {"crawl": 1},
        "patient",
    )
    with RunningWorker(worker):
        wait_until(lambda: held_by(stack, job_id, "patient"), timeout=10)
        while job_row(stack, job_id)["status"] == "running":
            reclaim(stack)
            assert job_row(stack, job_id)["status"] in ("running", "done")
            time.sleep(0.3)
    finished = job_row(stack, job_id)
    assert (finished["status"], finished["attempts"], finished["last_error"]) == ("done", 1, None)
    assert finished["result"] == {"long": True}


@pytest.mark.parametrize("takeover", ["claimed_by_another", "reclaimed"])
def test_a_lost_lease_cancels_the_job_and_never_reports_it(stack, workspace, owner_api, tmp_path, takeover):
    [job_id] = queue_crawls(owner_api, stack, 1)
    cancelled = threading.Event()

    def handler(job, control):
        if control.cancelled.wait(LEASE_SECONDS * 4):
            cancelled.set()
        return {"stale": True}

    worker = build_worker(workspace, tmp_path, {"crawl": handler}, {"crawl": 1}, "loser")
    with RunningWorker(worker):
        wait_until(lambda: held_by(stack, job_id, "loser"), timeout=10)
        if takeover == "claimed_by_another":
            sql(stack, "update core.jobs set locked_by = 'thief' where id = %(id)s", {"id": job_id})
        else:
            reclaim_and_park(stack, job_id)
        wait_until(cancelled.is_set, timeout=LEASE_SECONDS * 2)
        wait_until(lambda: worker.running()["crawl"] == 0, timeout=5)
    row = job_row(stack, job_id)
    assert row["result"] is None
    if takeover == "claimed_by_another":
        assert (row["status"], row["locked_by"]) == ("running", "thief")
    else:
        assert (row["status"], row["last_error"]) == ("queued", "lease_expired")


def test_sigterm_releases_unfinished_jobs_and_exits_cleanly(stack, workspace, owner_api, tmp_path):
    [job_id] = queue_crawls(owner_api, stack, 1)
    process = start_process(workspace, tmp_path, "stopping", SHUTDOWN_GRACE_SECONDS="1")
    try:
        wait_until(lambda: held_by(stack, job_id, "stopping"), timeout=20, interval=0.1)
        process.send_signal(signal.SIGTERM)
        assert process.wait(20) == 0
    finally:
        process.kill()
    row = job_row(stack, job_id)
    assert (row["status"], row["last_error"], row["locked_by"], row["attempts"]) == (
        "queued",
        "worker_shutdown",
        None,
        0,
    )
    assert_no_secrets(process.stderr.read().decode(), workspace)


def test_storage_writes_only_into_a_running_crawl_jobs_folder(stack, workspace, owner_api, worker_api, tmp_path):
    queue_crawls(owner_api, stack, 2)
    [job] = worker_api.claim_jobs(["crawl"], 1, "uploader", 60)
    [other] = sql(
        stack, "select id from core.jobs where workspace_id = %(ws)s and status = 'queued'", {"ws": workspace.id}
    )
    pages = tmp_path / "pages.jsonl.gz"
    pages.write_bytes(b"\x1f\x8bpages")
    shot = tmp_path / "home.jpg"
    shot.write_bytes(b"\xff\xd8jpeg")
    folder = f"{workspace.id}/{job.id}"

    worker_api.upload(CRAWL_BUCKET, f"{folder}/pages.jsonl.gz", pages, "application/gzip")
    worker_api.upload(CRAWL_BUCKET, f"{folder}/pages.jsonl.gz", pages, "application/gzip")
    worker_api.upload(CRAWL_BUCKET, f"{folder}/home.jpg", shot, "image/jpeg")
    assert worker_api.download(CRAWL_BUCKET, f"{folder}/pages.jsonl.gz") == b"\x1f\x8bpages"
    assert worker_api.download(CRAWL_BUCKET, f"{folder}/home.jpg") == b"\xff\xd8jpeg"

    for refused in (
        f"{workspace.id}/{other['id']}/pages.jsonl.gz",
        f"{uuid.uuid4()}/{job.id}/pages.jsonl.gz",
        f"{folder}/notes.txt",
    ):
        with pytest.raises(Forbidden):
            worker_api.upload(CRAWL_BUCKET, refused, pages, "application/gzip")

    worker_api.complete_job(job.id, "uploader", {})
    with pytest.raises(Forbidden):
        worker_api.upload(CRAWL_BUCKET, f"{folder}/pages.jsonl.gz", pages, "application/gzip")
    assert worker_api.download(CRAWL_BUCKET, f"{folder}/pages.jsonl.gz") == b"\x1f\x8bpages"


def test_health_is_200_once_logged_in_and_polling(stack, workspace, owner_api, tmp_path):
    [job_id] = queue_crawls(owner_api, stack, 1)
    release = threading.Event()
    worker = build_worker(
        workspace, tmp_path, {"crawl": lambda job, control: release.wait(10) and {}}, {"crawl": 2}, "healthy"
    )
    server = HealthServer("127.0.0.1", 0, worker.health)
    server.start()
    url = f"http://127.0.0.1:{server.port}/health"
    try:
        assert httpx.get(url).status_code == 503
        with RunningWorker(worker):
            wait_until(lambda: held_by(stack, job_id, "healthy"), timeout=10)
            wait_until(lambda: httpx.get(url).status_code == 200, timeout=5)
            body = httpx.get(url).json()
            assert body["status"] == "ok"
            assert body["worker"] == "healthy"
            assert body["logged_in"] is True
            assert body["running"] == {"crawl": 1}
            assert body["limits"] == {"crawl": 2}
            release.set()
            wait_until(lambda: job_row(stack, job_id)["status"] == "done", timeout=10)
        assert httpx.get(url).status_code == 503
    finally:
        server.stop()


def test_a_rejected_login_stops_the_worker_at_start(workspace, tmp_path):
    environment = workspace.worker_environment(
        WORKER_PASSWORD="not-the-password", WORKER_KINDS="crawl", HEALTH_PORT="0", WORK_DIR=str(tmp_path)
    )
    assert main(environment, HandlerRegistry({"crawl": lambda job, control: {}})) == EXIT_LOGIN_REJECTED


def insert_job(stack: Stack, workspace: Workspace, kind: str, max_attempts: int = 5) -> uuid.UUID:
    rows = sql(
        stack,
        "insert into core.jobs (workspace_id, kind, max_attempts) values (%(ws)s, %(kind)s, %(max)s) returning id",
        {"ws": workspace.id, "kind": kind, "max": max_attempts},
    )
    return rows[0]["id"]


def test_a_retryable_failure_on_the_last_attempt_buries_the_job(stack, workspace, tmp_path):
    job_id = insert_job(stack, workspace, "webhook", max_attempts=1)

    def handler(job, control):
        raise JobFailure("endpoint_unreachable", retry=True)

    with RunningWorker(build_worker(workspace, tmp_path, {"webhook": handler}, {"webhook": 1}, "burier")):
        wait_until(
            lambda: job_row(stack, job_id)["status"] != "queued" and job_row(stack, job_id)["status"] != "running"
        )
    row = job_row(stack, job_id)
    assert (row["status"], row["last_error"], row["attempts"]) == ("dead", "endpoint_unreachable", 1)


def test_a_result_the_database_refuses_fails_the_job_without_retry(stack, workspace, tmp_path):
    job_id = insert_job(stack, workspace, "backfill")
    with RunningWorker(
        build_worker(workspace, tmp_path, {"backfill": lambda job, control: {}}, {"backfill": 1}, "refused")
    ):
        wait_until(lambda: job_row(stack, job_id)["status"] == "failed", timeout=10)
    row = job_row(stack, job_id)
    assert (row["last_error"], row["attempts"], row["result"]) == ("backfill_result_required", 1, None)
