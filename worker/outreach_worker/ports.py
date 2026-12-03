from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any, Protocol
from uuid import UUID

from .models import Job


@dataclass(frozen=True)
class Claimed:
    jobs: list[Job] = field(default_factory=list)
    invalid_ids: list[UUID] = field(default_factory=list)
    unreadable: int = 0


class JobApi(Protocol):
    def rpc(self, name: str, args: dict[str, Any]) -> Any: ...

    def upload(self, bucket: str, object_name: str, local_path: Path, content_type: str) -> None: ...

    def download(self, bucket: str, object_name: str) -> bytes: ...

    def delete(self, bucket: str, object_names: Sequence[str]) -> list[str]: ...

    def read_secret(self, ref: str) -> str: ...

    def mask(self, *values: str | None, slot: str | None = None) -> None: ...

    def redact(self, text: str) -> str: ...


class QueueApi(Protocol):
    @property
    def logged_in(self) -> bool: ...

    def claim_jobs(self, kinds: Sequence[str], n: int, worker: str, lease_seconds: int) -> Claimed: ...

    def renew_job(self, job_id: UUID, worker: str, lease_seconds: int, timeout: float) -> datetime: ...

    def complete_job(self, job_id: UUID, worker: str, result: dict[str, Any]) -> None: ...

    def fail_job(self, job_id: UUID, worker: str, error: str, retry: bool) -> str: ...

    def release_job(self, job_id: UUID, worker: str, timeout: float) -> str: ...
