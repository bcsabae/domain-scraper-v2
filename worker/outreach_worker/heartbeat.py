from __future__ import annotations

import threading
import time
from collections.abc import Callable
from datetime import UTC, datetime


class Heartbeat:
    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._lock = threading.Lock()
        self._last_contact: float | None = None
        self._last_contact_at: datetime | None = None
        self._failures = 0
        self._last_error: str | None = None

    def contact(self) -> None:
        with self._lock:
            self._last_contact = self._clock()
            self._last_contact_at = datetime.now(UTC)
            self._failures = 0
            self._last_error = None

    def failure(self, code: str) -> None:
        with self._lock:
            self._failures += 1
            self._last_error = code

    def seconds_since_contact(self) -> float | None:
        with self._lock:
            return None if self._last_contact is None else self._clock() - self._last_contact

    def snapshot(self) -> dict[str, object]:
        with self._lock:
            return {
                "last_poll_at": self._last_contact_at.isoformat() if self._last_contact_at else None,
                "api_failures": self._failures,
                "last_api_error": self._last_error,
            }
