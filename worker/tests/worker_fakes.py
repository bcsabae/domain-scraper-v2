from __future__ import annotations

import threading
import time
import uuid
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import UUID

from outreach_worker.backoff import Backoff
from outreach_worker.errors import ApiError
from outreach_worker.lease import LeaseTiming
from outreach_worker.loop import LoopConfig, Worker
from outreach_worker.models import Job
from outreach_worker.ports import Claimed
from outreach_worker.redaction import Redactor


def make_job(kind: str = "crawl", **overrides: Any) -> Job:
    values = {
        "id": uuid.uuid4(),
        "kind": kind,
        "payload": {},
        "attempts": 1,
        "max_attempts": 5,
        "company_id": None,
        "locked_until": datetime.now(UTC) + timedelta(minutes=5),
        "context": {},
    }
    return Job.model_validate(values | overrides)


@dataclass
class Call:
    name: str
    args: tuple
    at: float = field(default_factory=time.monotonic)


class FakeApi:
    def __init__(self, jobs: Sequence[Job] = ()) -> None:
        self.queue = list(jobs)
        self.calls: list[Call] = []
        self.claim_errors: dict[str, list[ApiError]] = {}
        self.renew_delay = 0.0
        self.release_delay = 0.0
        self.complete_delay = 0.0
        self.invalid_claims: list[UUID] = []
        self.unreadable_claims = 0
        self.release_errors: dict[UUID, list[ApiError]] = {}
        self.renew_errors: dict[UUID, list[ApiError]] = {}
        self.report_errors: dict[UUID, list[ApiError]] = {}
        self.logged_in = True
        self.redactor = Redactor()
        self._lock = threading.Lock()

    def _record(self, name: str, *args: Any) -> None:
        with self._lock:
            self.calls.append(Call(name, args))

    def named(self, name: str) -> list[Call]:
        with self._lock:
            return [call for call in self.calls if call.name == name]

    def redact(self, text: str) -> str:
        return self.redactor.redact(text)

    def mask(self, *values: str | None) -> None:
        self._record("mask", *values)
        self.redactor.add(*values)

    def claim_jobs(self, kinds: Sequence[str], n: int, worker: str, lease_seconds: int) -> Claimed:
        self._record("claim_jobs", tuple(kinds), n, worker, lease_seconds)
        with self._lock:
            errors = self.claim_errors.get(kinds[0])
            if errors:
                raise errors.pop(0)
            picked = [job for job in self.queue if job.kind in kinds][:n]
            for job in picked:
                self.queue.remove(job)
            invalid, self.invalid_claims = self.invalid_claims, []
            unreadable, self.unreadable_claims = self.unreadable_claims, 0
            return Claimed(jobs=picked, invalid_ids=invalid, unreadable=unreadable)

    def renew_job(self, job_id: UUID, worker: str, lease_seconds: int, timeout: float) -> datetime:
        self._record("renew_job", job_id, worker, lease_seconds, timeout)
        if self.renew_delay:
            time.sleep(self.renew_delay)
        self._raise_planned(self.renew_errors, job_id)
        return datetime.now(UTC) + timedelta(seconds=lease_seconds)

    def complete_job(self, job_id: UUID, worker: str, result: dict) -> None:
        self._record("complete_job", job_id, worker, result)
        if self.complete_delay:
            time.sleep(self.complete_delay)
        self._raise_planned(self.report_errors, job_id)

    def fail_job(self, job_id: UUID, worker: str, error: str, retry: bool) -> str:
        self._record("fail_job", job_id, worker, error, retry)
        self._raise_planned(self.report_errors, job_id)
        return "queued" if retry else "failed"

    def release_job(self, job_id: UUID, worker: str, timeout: float) -> str:
        self._record("release_job", job_id, worker, timeout)
        if self.release_delay:
            time.sleep(self.release_delay)
        self._raise_planned(self.release_errors, job_id)
        return "queued"

    def rpc(self, name: str, args: dict[str, Any]) -> Any:
        self._record("rpc", name, args)

    def upload(self, bucket: str, object_name: str, local_path: Path, content_type: str) -> None:
        self._record("upload", bucket, object_name, local_path, content_type)

    def download(self, bucket: str, object_name: str) -> bytes:
        self._record("download", bucket, object_name)
        return b""

    def delete(self, bucket: str, object_names: Sequence[str]) -> list[str]:
        self._record("delete", bucket, list(object_names))
        return list(object_names)

    def read_secret(self, ref: str) -> str:
        self._record("read_secret", ref)
        return ref

    def _raise_planned(self, planned: dict[UUID, list[ApiError]], job_id: UUID) -> None:
        with self._lock:
            errors = planned.get(job_id)
            error = errors.pop(0) if errors else None
        if error is not None:
            raise error


def loop_config(
    work_root: Path, limits: dict[str, int], lease_seconds: float = 30, renew_interval: float = 0.05, **overrides: Any
) -> LoopConfig:
    values = {
        "worker": "test-worker",
        "limits": limits,
        "timing": LeaseTiming(lease_seconds, renew_interval, renew_interval / 2),
        "poll_seconds": 0.05,
        "shutdown_grace_seconds": 1.0,
        "work_root": work_root,
        "claim_backoff": Backoff(0.05, 0.4),
        "report_backoff": Backoff(0.01, 0.05),
    }
    return LoopConfig(**(values | overrides))


class RunningWorker:
    def __init__(self, worker: Worker) -> None:
        self.worker = worker
        self.thread = threading.Thread(target=worker.run, daemon=True)

    def __enter__(self) -> Worker:
        self.thread.start()
        return self.worker

    def __exit__(self, *exc: object) -> None:
        self.stop()

    def stop(self, timeout: float = 10) -> None:
        self.worker.stop()
        self.thread.join(timeout)
        assert not self.thread.is_alive(), "worker did not stop"


def wait_until(condition: Callable[[], bool], timeout: float = 5, interval: float = 0.01) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if condition():
            return
        time.sleep(interval)
    raise AssertionError("condition not met in time")
