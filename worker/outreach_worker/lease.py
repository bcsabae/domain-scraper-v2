from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from uuid import UUID

from .errors import ApiError, LeaseLost
from .ports import QueueApi

log = logging.getLogger(__name__)

LEASE_EXPIRED = "lease_expired"


@dataclass(frozen=True)
class LeaseTiming:
    lease_seconds: int
    renew_interval: float
    renew_timeout: float


@dataclass(frozen=True)
class LeaseEvents:
    lost: Callable[[str], None]
    renewed: Callable[[], None]
    renew_failed: Callable[[str], None]


class LeaseKeeper:
    def __init__(
        self,
        api: QueueApi,
        job_id: UUID,
        holder: str,
        timing: LeaseTiming,
        held_since: float,
        events: LeaseEvents,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._api = api
        self._job_id = job_id
        self._holder = holder
        self._timing = timing
        self._events = events
        self._clock = clock
        self._deadline = held_since + timing.lease_seconds
        self._lock = threading.Lock()
        self._stopped = threading.Event()
        self._timer: threading.Timer | None = None
        self._thread = threading.Thread(target=self._keep, name=f"lease-{job_id}", daemon=True)

    def start(self) -> None:
        self._arm(self._deadline)
        self._thread.start()

    def stop(self) -> None:
        with self._lock:
            self._stopped.set()
            self._cancel_timer()

    def _arm(self, deadline: float) -> None:
        with self._lock:
            if self._stopped.is_set():
                return
            self._cancel_timer()
            self._deadline = deadline
            self._timer = threading.Timer(max(0.0, deadline - self._clock()), self._lose, (LEASE_EXPIRED,))
            self._timer.daemon = True
            self._timer.start()

    def _cancel_timer(self) -> None:
        if self._timer is not None:
            self._timer.cancel()

    def _lose(self, reason: str) -> None:
        with self._lock:
            if self._stopped.is_set():
                return
            self._stopped.set()
            self._cancel_timer()
        self._events.lost(reason)

    def _keep(self) -> None:
        while True:
            remaining = self._deadline - self._clock()
            if remaining <= 0 or self._stopped.wait(min(self._timing.renew_interval, remaining)):
                return
            self._renew()

    def _renew(self) -> None:
        requested_at = self._clock()
        try:
            self._api.renew_job(self._job_id, self._holder, self._timing.lease_seconds, self._timing.renew_timeout)
        except LeaseLost as error:
            self._lose(error.code)
            return
        except ApiError as error:
            if not self._stopped.is_set():
                log.warning("lease renewal of job %s failed: %s", self._job_id, error.code)
                self._events.renew_failed(error.code)
            return
        self._arm(requested_at + self._timing.lease_seconds)
        self._events.renewed()
