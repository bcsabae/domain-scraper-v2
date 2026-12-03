from __future__ import annotations

import re
from collections.abc import Callable, Sequence
from datetime import datetime
from pathlib import Path
from typing import Any
from urllib.parse import quote
from uuid import UUID

import httpx
from pydantic import TypeAdapter, ValidationError

from .auth import AuthSession
from .errors import (
    LEASE_GONE_CODES,
    ApiError,
    ContractViolation,
    Forbidden,
    Invalid,
    LeaseLost,
    NotFound,
    Rejected,
)
from .models import DeletedObject, Job
from .ports import Claimed
from .redaction import Redactor
from .settings import Settings
from .transport import NO_DEADLINE, Deadline, json_body, send, unavailable

API_SCHEMA = "api_v1"
CRAWL_BUCKET = "crawls"
REQUEST_TIMEOUT_SECONDS = 60
FORBIDDEN_SQLSTATE = "42501"
NOT_FOUND_SQLSTATE = "P0002"
INVALID_SQLSTATE = "22023"
_RPC_NAME = re.compile(r"^[a-z][a-z0-9_]*$")
_TIMESTAMP = TypeAdapter(datetime)
_STATUS = TypeAdapter(str)
_ROWS = TypeAdapter(list[dict[str, Any]])


_DELETED = TypeAdapter(list[DeletedObject])


def postgrest_error(response: httpx.Response) -> ApiError:
    data = json_body(response)
    body = data if isinstance(data, dict) else {}
    sqlstate = str(body.get("code") or "")
    message = str(body.get("message") or "")
    detail = str(body.get("details") or "")
    if message in LEASE_GONE_CODES:
        return LeaseLost(message, detail)
    if sqlstate == FORBIDDEN_SQLSTATE:
        return Forbidden(message, detail)
    if sqlstate == NOT_FOUND_SQLSTATE:
        return NotFound(message, detail)
    if sqlstate == INVALID_SQLSTATE:
        return Invalid(message, detail)
    if transient := unavailable(response):
        return transient
    if response.status_code in (401, 403):
        return Forbidden(message or f"http_{response.status_code}", detail)
    return Rejected(sqlstate or f"http_{response.status_code}", message)


def storage_error(response: httpx.Response) -> ApiError:
    data = json_body(response)
    body = data if isinstance(data, dict) else {}
    reported = str(body.get("statusCode") or "")
    status = int(reported) if reported.isdigit() else response.status_code
    detail = str(body.get("message") or body.get("error") or "")
    if transient := unavailable(response):
        return transient
    if status in (401, 403):
        return Forbidden("storage_forbidden", detail)
    if status == 404:
        return NotFound("object_not_found", detail)
    return Rejected("storage_rejected", detail)


def claimed_from(rows: list[dict[str, Any]]) -> Claimed:
    jobs: list[Job] = []
    invalid: list[UUID] = []
    unreadable = 0
    for row in rows:
        try:
            jobs.append(Job.model_validate(row))
        except ValidationError:
            job_id = _readable_id(row)
            if job_id is None:
                unreadable += 1
            else:
                invalid.append(job_id)
    return Claimed(jobs=jobs, invalid_ids=invalid, unreadable=unreadable)


def _readable_id(row: dict[str, Any]) -> UUID | None:
    try:
        return UUID(str(row.get("id")))
    except ValueError:
        return None


def _parsed(adapter: TypeAdapter, value: Any, code: str) -> Any:
    try:
        return adapter.validate_python(value)
    except ValidationError as error:
        raise ContractViolation(code, f"{error.error_count()} validation errors") from None


class ApiClient:
    def __init__(
        self,
        base_url: str,
        publishable_key: str,
        workspace_id: UUID,
        auth: AuthSession,
        http: httpx.Client,
        redactor: Redactor,
    ) -> None:
        self._base_url = base_url
        self._publishable_key = publishable_key
        self._workspace_id = str(workspace_id)
        self._auth = auth
        self._http = http
        self._redactor = redactor

    @classmethod
    def from_settings(cls, settings: Settings, redactor: Redactor) -> ApiClient:
        http = httpx.Client(timeout=REQUEST_TIMEOUT_SECONDS, trust_env=False)
        key = settings.publishable_key.get_secret_value()
        password = settings.worker_password.get_secret_value()
        auth = AuthSession(http, settings.supabase_url, key, settings.worker_email, password, redactor)
        return cls(settings.supabase_url, key, settings.workspace_id, auth, http, redactor)

    @property
    def logged_in(self) -> bool:
        return self._auth.logged_in

    def login(self) -> None:
        self._auth.login()

    def close(self) -> None:
        self._http.close()

    def redact(self, text: str) -> str:
        return self._redactor.redact(text)

    def mask(self, *values: str | None) -> None:
        self._redactor.add(*values)

    def rpc(self, name: str, args: dict[str, Any], timeout: float | None = None) -> Any:
        if not _RPC_NAME.fullmatch(name):
            raise ValueError(f"invalid rpc name {name!r}")
        response = self._authorized(
            "POST",
            f"{self._base_url}/rest/v1/rpc/{name}",
            {"Content-Profile": API_SCHEMA, "Accept-Profile": API_SCHEMA, "x-workspace-id": self._workspace_id},
            Deadline.within(timeout),
            json=args,
        )
        if response.is_success:
            return json_body(response)
        raise postgrest_error(response)

    def upload(self, bucket: str, object_name: str, local_path: Path, content_type: str) -> None:
        with local_path.open("rb") as handle:
            response = self._authorized(
                "POST",
                self._object_url(bucket, object_name),
                {"Content-Type": content_type, "x-upsert": "true"},
                NO_DEADLINE,
                rewind=lambda: handle.seek(0),
                content=handle,
            )
        if not response.is_success:
            raise storage_error(response)

    def download(self, bucket: str, object_name: str) -> bytes:
        response = self._authorized("GET", self._object_url(bucket, object_name, "authenticated/"), {}, NO_DEADLINE)
        if not response.is_success:
            raise storage_error(response)
        return response.content

    def delete(self, bucket: str, object_names: Sequence[str]) -> list[str]:
        response = self._authorized(
            "DELETE",
            f"{self._base_url}/storage/v1/object/{quote(bucket)}",
            {},
            NO_DEADLINE,
            json={"prefixes": list(object_names)},
        )
        if not response.is_success:
            raise storage_error(response)
        deleted = _parsed(_DELETED, json_body(response) or [], "invalid_deleted_objects")
        return [item.name for item in deleted]

    def read_secret(self, ref: str) -> str:
        value = self.rpc("read_secret", {"p_ref": ref})
        if not isinstance(value, str):
            raise NotFound("secret_not_found")
        self._redactor.add(value)
        return value

    def claim_jobs(self, kinds: Sequence[str], n: int, worker: str, lease_seconds: int) -> Claimed:
        rows = self.rpc(
            "claim_jobs", {"p_kinds": list(kinds), "p_n": n, "p_worker": worker, "p_lease_seconds": lease_seconds}
        )
        return claimed_from(_parsed(_ROWS, rows or [], "invalid_claimed_jobs"))

    def renew_job(self, job_id: UUID, worker: str, lease_seconds: int, timeout: float | None = None) -> datetime:
        until = self.rpc(
            "renew_job", {"p_job_id": str(job_id), "p_worker": worker, "p_lease_seconds": lease_seconds}, timeout
        )
        return _parsed(_TIMESTAMP, until, "invalid_lease")

    def complete_job(self, job_id: UUID, worker: str, result: dict[str, Any]) -> None:
        self.rpc("complete_job", {"p_job_id": str(job_id), "p_worker": worker, "p_result": result})

    def fail_job(self, job_id: UUID, worker: str, error: str, retry: bool) -> str:
        status = self.rpc("fail_job", {"p_job_id": str(job_id), "p_worker": worker, "p_error": error, "p_retry": retry})
        return _parsed(_STATUS, status, "invalid_job_status")

    def release_job(self, job_id: UUID, worker: str, timeout: float | None = None) -> str:
        status = self.rpc("release_job", {"p_job_id": str(job_id), "p_worker": worker}, timeout)
        return _parsed(_STATUS, status, "invalid_job_status")

    def _object_url(self, bucket: str, object_name: str, access: str = "") -> str:
        return f"{self._base_url}/storage/v1/object/{access}{quote(bucket)}/{quote(object_name, safe='/')}"

    def _authorized(
        self,
        method: str,
        url: str,
        headers: dict[str, str],
        deadline: Deadline,
        rewind: Callable[[], object] | None = None,
        **options: Any,
    ) -> httpx.Response:
        token = self._auth.access_token(deadline)
        response = send(self._http, method, url, deadline, headers=self._headers(token, headers), **options)
        if response.status_code != 401:
            return response
        token = self._auth.renew_after_rejection(token, deadline)
        if rewind is not None:
            rewind()
        return send(self._http, method, url, deadline, headers=self._headers(token, headers), **options)

    def _headers(self, token: str, extra: dict[str, str]) -> dict[str, str]:
        return {"apikey": self._publishable_key, "Authorization": f"Bearer {token}", **extra}
