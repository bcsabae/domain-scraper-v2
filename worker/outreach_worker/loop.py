from __future__ import annotations

import logging
import secrets
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .backoff import Backoff
from .errors import ApiError
from .failures import describe_exception, failure_text
from .handlers import HandlerRegistry
from .heartbeat import Heartbeat
from .lease import LeaseTiming
from .models import Job
from .ports import JobApi, QueueApi
from .runs import JobRun, RunHooks, RunSettings
from .settings import Settings

log = logging.getLogger(__name__)

HEALTHY_POLL_FACTOR = 3
MAX_CLAIM_BACKOFF_SECONDS = 60
MAX_REPORT_BACKOFF_SECONDS = 30
HOLDER_SUFFIX_BYTES = 4


def new_holder(worker: str) -> str:
    return f"{worker}:{secrets.token_hex(HOLDER_SUFFIX_BYTES)}"


@dataclass(frozen=True)
class LoopConfig:
    worker: str
    limits: dict[str, int]
    timing: LeaseTiming
    poll_seconds: float
    shutdown_grace_seconds: float
    work_root: Path
    claim_backoff: Backoff
    report_backoff: Backoff

    @classmethod
    def from_settings(cls, settings: Settings) -> LoopConfig:
        return cls(
            worker=settings.worker_name,
            limits=settings.limits(),
            timing=LeaseTiming(settings.lease_seconds, settings.renew_interval(), settings.renew_timeout()),
            poll_seconds=settings.poll_seconds,
            shutdown_grace_seconds=settings.shutdown_grace_seconds,
            work_root=settings.work_dir,
            claim_backoff=Backoff(settings.poll_seconds, max(settings.poll_seconds, MAX_CLAIM_BACKOFF_SECONDS)),
            report_backoff=Backoff(1, MAX_REPORT_BACKOFF_SECONDS),
        )

    def run_settings(self) -> RunSettings:
        return RunSettings(timing=self.timing, work_root=self.work_root, report_backoff=self.report_backoff)

    def busy_window(self) -> float:
        return self.timing.renew_interval + HEALTHY_POLL_FACTOR * self.poll_seconds

    def idle_window(self) -> float:
        return HEALTHY_POLL_FACTOR * self.poll_seconds


class Worker:
    def __init__(
        self,
        queue: QueueApi,
        job_api: JobApi,
        registry: HandlerRegistry,
        config: LoopConfig,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._queue = queue
        self._job_api = job_api
        self._registry = registry
        self._config = config
        self._run_settings = config.run_settings()
        self._clock = clock
        self._heartbeat = Heartbeat(clock)
        self._hooks = RunHooks(finished=self._finished, renewed=self._renewed, renew_failed=self._heartbeat.failure)
        self._runs: set[JobRun] = set()
        self._lock = threading.Lock()
        self._wake = threading.Event()
        self._stopping = threading.Event()
        self._claim_failures = 0

    def stop(self) -> None:
        self._stopping.set()
        self._wake.set()

    def run(self) -> None:
        log.info("worker %s started for %s", self._config.worker, self._config.limits)
        try:
            self._config.work_root.mkdir(parents=True, exist_ok=True)
            while not self._stopping.is_set():
                self._wake.clear()
                self._claim_failures = 0 if self._claim_free_slots() else self._claim_failures + 1
                self._wake.wait(self._next_wait())
        finally:
            self._shut_down()

    def running(self) -> dict[str, int]:
        with self._lock:
            counts = dict.fromkeys(self._config.limits, 0)
            for run in self._runs:
                counts[run.job.kind] += 1
            return counts

    def health(self) -> tuple[bool, dict[str, Any]]:
        running = self.running()
        window = self._config.busy_window() if not self._free_slots(running) else self._config.idle_window()
        since = self._heartbeat.seconds_since_contact()
        logged_in = self._queue.logged_in
        healthy = logged_in and since is not None and since <= window and not self._stopping.is_set()
        return healthy, {
            "status": "ok" if healthy else "unavailable",
            "worker": self._config.worker,
            "logged_in": logged_in,
            "stopping": self._stopping.is_set(),
            "running": running,
            "limits": self._config.limits,
            **self._heartbeat.snapshot(),
        }

    def _next_wait(self) -> float:
        if self._claim_failures:
            return self._config.claim_backoff.delay(self._claim_failures)
        return self._config.poll_seconds

    def _claim_free_slots(self) -> bool:
        free_slots = self._free_slots(self.running())
        outcomes = [self._claim(kind, free) for kind, free in free_slots.items() if not self._stopping.is_set()]
        if free_slots and all(outcomes):
            self._heartbeat.contact()
        return all(outcomes)

    def _claim(self, kind: str, free: int) -> bool:
        holder = new_holder(self._config.worker)
        held_since = self._clock()
        try:
            jobs = self._queue.claim_jobs([kind], free, holder, self._config.timing.lease_seconds)
        except ApiError as error:
            self._heartbeat.failure(error.code)
            log.warning("claiming %s jobs failed (%s)", kind, error.code)
            return False
        for job in jobs:
            self._start(job, holder, held_since)
        return True

    def _free_slots(self, running: dict[str, int]) -> dict[str, int]:
        return {kind: limit - running[kind] for kind, limit in self._config.limits.items() if limit > running[kind]}

    def _start(self, job: Job, holder: str, held_since: float) -> None:
        log.info("job %s (%s) claimed by %s, attempt %d", job.id, job.kind, holder, job.attempts)
        try:
            run = JobRun(
                job,
                holder,
                self._queue,
                self._job_api,
                self._registry.handler_for(job.kind),
                self._run_settings,
                held_since,
                self._hooks,
                self._clock,
            )
        except Exception as error:
            self._fail_unstartable(job, holder, error)
            return
        with self._lock:
            self._runs.add(run)
        run.start()

    def _fail_unstartable(self, job: Job, holder: str, error: Exception) -> None:
        message = failure_text(describe_exception(error), self._job_api.redact)
        log.error("job %s could not be started: %s", job.id, message)
        try:
            self._queue.fail_job(job.id, holder, message, True)
        except ApiError as failure:
            log.error("job %s: failing it was refused: %s", job.id, failure.code)

    def _renewed(self) -> None:
        if not self._free_slots(self.running()):
            self._heartbeat.contact()

    def _finished(self, run: JobRun) -> None:
        with self._lock:
            self._runs.discard(run)
        log.info("job %s finished", run.job.id)
        self._wake.set()

    def _shut_down(self) -> None:
        self._stopping.set()
        with self._lock:
            runs = list(self._runs)
        log.info("worker %s stopping; %d job(s) running", self._config.worker, len(runs))
        for run in runs:
            run.request_stop()
        deadline = self._clock() + self._config.shutdown_grace_seconds
        for run in runs:
            if not run.join(max(0.0, deadline - self._clock())):
                run.release()
        log.info("worker %s stopped", self._config.worker)
