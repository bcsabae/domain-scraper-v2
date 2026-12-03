from __future__ import annotations

from typing import Any

import httpx

from .errors import ApiUnavailable


def send(http: httpx.Client, method: str, url: str, timeout: float | None, **options: Any) -> httpx.Response:
    try:
        response = http.request(method, url, timeout=http.timeout if timeout is None else timeout, **options)
    except httpx.TransportError as error:
        raise ApiUnavailable("network_error", type(error).__name__) from None
    if response.status_code >= 500:
        raise ApiUnavailable(f"http_{response.status_code}")
    return response


def json_body(response: httpx.Response) -> Any:
    if not response.content:
        return None
    try:
        return response.json()
    except ValueError:
        return None
