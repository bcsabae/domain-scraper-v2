from __future__ import annotations

import threading
from collections.abc import Iterable, Mapping, Sequence
from pathlib import Path
from typing import Any, Protocol

from .errors import Refusal
from .models import Job
from .ports import JobApi

LIFECYCLE_RPCS = frozenset({"claim_jobs", "renew_job", "complete_job", "fail_job", "release_job"})


class JobFailure(Exception):
    def __init__(self, reason: str, retry: bool) -> None:
        super().__init__(reason)
        self.reason = reason
        self.retry = retry


class JobCancelled(Exception):
    pass


class JobControl:
    def __init__(self, api: JobApi, worker: str, work_dir: Path) -> None:
        self._api = api
        self.worker = worker
        self.work_dir = work_dir
        self.stopping = threading.Event()
        self.cancelled = threading.Event()

    def raise_if_cancelled(self) -> None:
        if self.cancelled.is_set():
            raise JobCancelled()

    def rpc(self, name: str, args: dict[str, Any]) -> Any:
        if name in LIFECYCLE_RPCS:
            raise JobFailure(f"lifecycle_rpc_refused: {name}", retry=False)
        try:
            return self._api.rpc(name, args)
        except Refusal as refusal:
            raise JobFailure(str(refusal), retry=refusal.retry_job) from None

    def save(self, name: str, job: Job, **args: Any) -> Any:
        return self.rpc(name, {"p_job_id": str(job.id), "p_worker": self.worker, **args})

    def mask(self, *values: str | None, slot: str | None = None) -> None:
        self._api.mask(*values, slot=slot)

    def upload(self, bucket: str, object_name: str, local_path: Path, content_type: str) -> None:
        self.raise_if_cancelled()
        self._api.upload(bucket, object_name, local_path, content_type)

    def download(self, bucket: str, object_name: str) -> bytes:
        return self._api.download(bucket, object_name)

    def delete(self, bucket: str, object_names: Sequence[str]) -> list[str]:
        self.raise_if_cancelled()
        return self._api.delete(bucket, object_names)

    def read_secret(self, ref: str) -> str:
        return self._api.read_secret(ref)


class Handler(Protocol):
    def __call__(self, job: Job, control: JobControl) -> dict[str, Any]: ...


class HandlerRegistry:
    def __init__(self, handlers: Mapping[str, Handler] | None = None) -> None:
        self._handlers = dict(handlers or {})

    def handler_for(self, kind: str) -> Handler:
        if kind not in self._handlers:
            raise LookupError(f"no handler for job kind {kind!r}")
        return self._handlers[kind]

    def missing(self, kinds: Iterable[str]) -> list[str]:
        return [kind for kind in kinds if kind not in self._handlers]
