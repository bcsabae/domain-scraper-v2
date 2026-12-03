from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Any

import httpx

from .errors import ApiUnavailable

DEADLINE_PASSED = "deadline_passed"
RETRIED_STATUSES = frozenset({httpx.codes.REQUEST_TIMEOUT, httpx.codes.TOO_MANY_REQUESTS})
AUTH_STATUSES = frozenset({httpx.codes.UNAUTHORIZED, httpx.codes.FORBIDDEN})


@dataclass(frozen=True)
class Deadline:
    at: float | None

    @classmethod
    def within(cls, seconds: float | None) -> Deadline:
        return cls(None if seconds is None else time.monotonic() + seconds)

    def remaining(self) -> float | None:
        if self.at is None:
            return None
        left = self.at - time.monotonic()
        if left <= 0:
            raise ApiUnavailable(DEADLINE_PASSED)
        return left


NO_DEADLINE = Deadline(None)


def send(http: httpx.Client, method: str, url: str, deadline: Deadline, **options: Any) -> httpx.Response:
    remaining = deadline.remaining()
    try:
        return http.request(method, url, timeout=http.timeout if remaining is None else remaining, **options)
    except httpx.HTTPError as error:
        raise ApiUnavailable("network_error", type(error).__name__) from None


def is_transient(status: int) -> bool:
    return status in RETRIED_STATUSES or httpx.codes.is_server_error(status)


def unavailable(response: httpx.Response) -> ApiUnavailable | None:
    if is_transient(response.status_code):
        return ApiUnavailable(f"http_{response.status_code}")
    return None


def json_body(response: httpx.Response) -> Any:
    if not response.content:
        return None
    try:
        return response.json()
    except ValueError:
        return None
