from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import json
import ssl
import time
from collections.abc import Callable
from typing import Any
from urllib.parse import urlsplit

import httpx
from pydantic import Field, ValidationError

from intel_framework import NetworkPolicy
from intel_framework.guard_proxy import GuardProxy

from ..handlers import JobControl, JobFailure
from ..models import ContractModel, Job
from .secrets import read_required_secret

TIMEOUT_SECONDS = 15
STANDARD_SECRET_PREFIX = "whsec_"
SIGNATURE_VERSION = "v1"
RETRIED_STATUSES = frozenset({408, 429})
HTTP_FORBIDDEN_PREFIX = "403"
BLOCKED_ADDRESS = "blocked_address"


class Webhook(ContractModel):
    id: str
    url: str = Field(min_length=1)
    secret_ref: str | None = None


def webhook_of(job: Job) -> Webhook:
    if not job.context.get("webhook"):
        raise JobFailure("webhook_not_found", retry=False)
    try:
        return Webhook.model_validate(job.context["webhook"])
    except ValidationError as error:
        raise JobFailure(f"invalid_webhook_context: {error.error_count()} errors", retry=False) from None


def require_https(url: str) -> str:
    parts = urlsplit(url)
    if parts.scheme != "https" or not parts.hostname:
        raise JobFailure("webhook_url_not_https", retry=False)
    return url


def signing_key(secret: str) -> bytes:
    if secret.startswith(STANDARD_SECRET_PREFIX):
        try:
            return base64.b64decode(secret.removeprefix(STANDARD_SECRET_PREFIX), validate=True)
        except binascii.Error:
            raise JobFailure("webhook_secret_invalid", retry=False) from None
    return secret.encode("utf-8")


def signature(secret: str, message_id: str, timestamp: int, body: bytes) -> str:
    signed = f"{message_id}.{timestamp}.".encode() + body
    digest = hmac.new(signing_key(secret), signed, hashlib.sha256).digest()
    return f"{SIGNATURE_VERSION},{base64.b64encode(digest).decode('ascii')}"


def request_body(payload: dict[str, Any]) -> bytes:
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def delivery_headers(message_id: str, timestamp: int, body: bytes, secret: str | None) -> dict[str, str]:
    headers = {
        "content-type": "application/json",
        "webhook-id": message_id,
        "webhook-timestamp": str(timestamp),
    }
    if secret is not None:
        headers["webhook-signature"] = signature(secret, message_id, timestamp, body)
    return headers


def response_result(status: int) -> dict[str, Any]:
    if 200 <= status < 300:
        return {"status": status}
    if 300 <= status < 400:
        raise JobFailure(f"webhook_redirect_not_followed: {status}", retry=False)
    raise JobFailure(f"webhook_http_{status}", retry=status in RETRIED_STATUSES or status >= 500)


def proxy_failure(guard: GuardProxy, url: str, error: httpx.ProxyError) -> JobFailure:
    if str(error).startswith(HTTP_FORBIDDEN_PREFIX):
        return JobFailure(f"webhook_{guard.verdict_for(url) or BLOCKED_ADDRESS}", retry=False)
    return JobFailure("webhook_unreachable", retry=True)


class WebhookHandler:
    def __init__(
        self,
        policy: NetworkPolicy | None = None,
        tls: ssl.SSLContext | None = None,
        timeout_seconds: float = TIMEOUT_SECONDS,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self._policy = policy or NetworkPolicy()
        self._tls = tls
        self._timeout = timeout_seconds
        self._clock = clock

    def __call__(self, job: Job, control: JobControl) -> dict[str, Any]:
        webhook = webhook_of(job)
        url = require_https(webhook.url)
        secret = read_required_secret(control, webhook.secret_ref, "webhook") if webhook.secret_ref else None
        body = request_body(job.payload)
        headers = delivery_headers(str(job.id), int(self._clock()), body, secret)
        control.raise_if_cancelled()
        return response_result(self._post(url, body, headers))

    def _post(self, url: str, body: bytes, headers: dict[str, str]) -> int:
        with GuardProxy(self._policy, None, self._timeout) as guard:
            try:
                with (
                    httpx.Client(
                        proxy=guard.url,
                        timeout=self._timeout,
                        follow_redirects=False,
                        trust_env=False,
                        verify=self._tls or True,
                    ) as client,
                    client.stream("POST", url, content=body, headers=headers) as response,
                ):
                    return response.status_code
            except httpx.ProxyError as error:
                raise proxy_failure(guard, url, error) from None
            except httpx.TimeoutException:
                raise JobFailure("webhook_timeout", retry=True) from None
            except httpx.TransportError as error:
                raise JobFailure(f"webhook_connection_error: {type(error).__name__}", retry=True) from None
