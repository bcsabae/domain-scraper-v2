from __future__ import annotations

from typing import Any

import httpx

from ...handlers import JobFailure

RETRIED_STATUSES = frozenset({408, 429})
AUTH_STATUSES = frozenset({401, 403})


def provider_client(timeout: float) -> httpx.Client:
    return httpx.Client(timeout=timeout, trust_env=False, follow_redirects=False)


def is_transient(status: int) -> bool:
    return status in RETRIED_STATUSES or status >= 500


def status_failure(service: str, status: int) -> JobFailure:
    if status in AUTH_STATUSES:
        return JobFailure(f"{service}_auth_rejected: http {status}", retry=False)
    if is_transient(status):
        return JobFailure(f"{service}_unavailable: http {status}", retry=True)
    return JobFailure(f"{service}_request_rejected: http {status}", retry=False)


def call(client: httpx.Client, service: str, method: str, url: str, **options: Any) -> httpx.Response:
    try:
        return client.request(method, url, **options)
    except httpx.TransportError as error:
        raise JobFailure(f"{service}_unreachable: {type(error).__name__}", retry=True) from None


def json_of(response: httpx.Response, service: str) -> Any:
    try:
        return response.json()
    except ValueError:
        raise JobFailure(f"{service}_invalid_response: not JSON", retry=True) from None
