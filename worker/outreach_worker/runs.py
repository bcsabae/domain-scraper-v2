from __future__ import annotations

import logging
import shutil
import tempfile
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .backoff import Backoff
from .errors import ApiError, ApiUnavailable, Invalid, LeaseLost
from .failures import describe_exception, failure_text
from .handlers import Handler, JobCancelled, JobControl, JobFailure
from .lease import LeaseEvents, LeaseKeeper, LeaseTiming
from .models import Job
from .ports import JobApi, QueueApi

log = logging.getLogger(__name__)

JOB_CANCELLED = "job_cancelled"


@dataclass(frozen=True)
class RunSettings:
    timing: LeaseTiming
    work_root: Path
    report_backoff: Backoff


@dataclass(frozen=True)
class RunHooks:
    finished: Callable[[JobRun], None]
    renewed: Callable[[], None]
    renew_failed: Callable[[str], None]


class JobRun:
    def __init__(
        self,
        job: Job,
        holder: str,
        queue: QueueApi,
        job_api: JobApi,
        handler: Handler,
        settings: RunSettings,
        held_since: float,
        hooks: RunHooks,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.job = job
        self.holder = holder
        self._queue = queue
        self._redact = job_api.redact
        self._handler = handler
        self._settings = settings
        self._hooks = hooks
        self._clock = clock
        self._work_dir = Path(tempfile.mkdtemp(prefix=f"{job.id}-", dir=settings.work_root))
        self.control = JobControl(job_api, holder, self._work_dir)
        self._lock = threading.Lock()
        self._settled = False
        self._reporting = False
        self._lost = threading.Event()
        events = LeaseEvents(lost=self._lose, renewed=hooks.renewed, renew_failed=hooks.renew_failed)
        self._keeper = LeaseKeeper(queue, job.id, holder, settings.timing, held_since, events, clock)
        self._thread = threading.Thread(target=self._execute, name=f"job-{job.id}", daemon=True)

    def start(self) -> None:
        self._keeper.start()
        try:
            self._thread.start()
        except BaseException:
            self._cleanup()
            raise

    def request_stop(self) -> None:
        self.control.stopping.set()

    @property
    def reporting(self) -> bool:
        return self._reporting and self._thread.is_alive()

    def join(self, timeout: float) -> bool:
        if self._thread.ident is None:
            return True
        self._thread.join(timeout)
        return not self._thread.is_alive()

    def release(self, timeout: float) -> None:
        if not self._claim_settlement():
            return
        self.control.cancelled.set()
        log.warning("job %s still running after the grace period; releasing it", self.job.id)
        self._report(lambda: self._queue.release_job(self.job.id, self.holder, timeout), resend_when_unavailable=False)
        self._cleanup()

    def _lose(self, reason: str) -> None:
        log.warning("job %s lost its lease (%s); its outcome will be discarded", self.job.id, reason)
        self._lost.set()
        self.control.cancelled.set()

    def _execute(self) -> None:
        try:
            report = self._outcome()
            if self._claim_settlement():
                self._reporting = True
                self._report(report, resend_when_unavailable=True)
        finally:
            self._cleanup()
            self._hooks.finished(self)

    def _cleanup(self) -> None:
        self._keeper.stop()
        shutil.rmtree(self._work_dir, ignore_errors=True)

    def _outcome(self) -> Callable[[], Any]:
        try:
            result = self._handler(self.job, self.control)
        except JobCancelled:
            return lambda: self._fail(JOB_CANCELLED, True)
        except JobFailure as failure:
            reason, retry = failure_text(failure.reason, self._redact), failure.retry
            return lambda: self._fail(reason, retry)
        except Exception as error:
            message = failure_text(describe_exception(error), self._redact)
            log.error("job %s raised %s", self.job.id, message)
            return lambda: self._fail(message, True)
        return lambda: self._complete(result)

    def _fail(self, error: str, retry: bool) -> None:
        self._queue.fail_job(self.job.id, self.holder, error, retry)

    def _complete(self, result: dict[str, Any]) -> None:
        try:
            self._queue.complete_job(self.job.id, self.holder, result)
        except (LeaseLost, ApiUnavailable):
            raise
        except ApiError as refusal:
            permanent = isinstance(refusal, Invalid)
            log.error("job %s: result refused (%s); failing it", self.job.id, refusal.code)
            self._fail(failure_text(str(refusal), self._redact), not permanent)

    def _claim_settlement(self) -> bool:
        with self._lock:
            if self._lost.is_set():
                log.info("job %s: lease lost, outcome dropped", self.job.id)
                return False
            if self._settled:
                return False
            self._settled = True
            return True

    def _report(self, report: Callable[[], Any], resend_when_unavailable: bool) -> None:
        give_up_at = self._clock() + self._settings.timing.lease_seconds
        for delay in self._settings.report_backoff.delays():
            try:
                report()
                return
            except LeaseLost as error:
                log.warning("job %s: %s while reporting; outcome dropped", self.job.id, error.code)
                return
            except ApiUnavailable as error:
                log.warning("job %s: reporting failed (%s)", self.job.id, error.code)
                if not resend_when_unavailable or self._clock() + delay > give_up_at:
                    log.error("job %s: giving up reporting; the lease will expire and requeue it", self.job.id)
                    self._keeper.stop()
                    return
            except ApiError as error:
                log.error("job %s: reporting refused: %s", self.job.id, error.code)
                return
            if self._lost.wait(delay):
                log.warning("job %s: lease lost before the outcome could be reported", self.job.id)
                return
