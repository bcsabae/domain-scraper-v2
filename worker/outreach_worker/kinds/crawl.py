from __future__ import annotations

import logging
from collections.abc import Callable
from typing import Any
from uuid import UUID

from pydantic import Field

from crawl_engine import ConfigError, CrawlOutcome
from crawl_engine.job import run_crawl_job
from net_guard import NetworkPolicy

from ..client import CRAWL_BUCKET
from ..handlers import JobControl, JobFailure
from ..models import ContractModel, Job
from .job_context import context_part, optional_context_part
from .secrets import read_required_secret

log = logging.getLogger(__name__)

CrawlRunner = Callable[..., CrawlOutcome]


class Presence(ContractModel):
    id: UUID
    url: str = Field(min_length=1)


class CrawlConfigContext(ContractModel):
    default: dict[str, Any] = Field(default_factory=dict)
    profile: dict[str, Any] = Field(default_factory=dict)
    secret_refs: dict[str, str] = Field(default_factory=dict)


class SavedRun(ContractModel):
    id: str
    status: str
    stats: dict[str, Any] = Field(default_factory=dict)


def profile_secrets(control: JobControl, secret_refs: dict[str, str]) -> dict[str, str]:
    return {name: read_required_secret(control, ref, name) for name, ref in secret_refs.items()}


def upload_files(control: JobControl, outcome: CrawlOutcome) -> int:
    uploads = outcome.uploads()
    for upload in uploads:
        control.upload(CRAWL_BUCKET, upload.object_name, upload.local_path, upload.content_type)
    return len(uploads)


def crawl_summary(run_id: Any, outcome: CrawlOutcome, uploaded: int) -> dict[str, Any]:
    return {
        "crawl_run_id": run_id,
        "status": outcome.status,
        "pages": outcome.stats.pages,
        "failed_pages": len(outcome.stats.failed_pages),
        "screenshots": len(outcome.screenshots),
        "uploaded_files": uploaded,
    }


def log_crawl(job: Job, outcome: CrawlOutcome) -> None:
    log.info(
        "job %s crawl %s: %d pages, %d failed pages, %d check errors",
        job.id,
        outcome.status,
        outcome.stats.pages,
        len(outcome.stats.failed_pages),
        len(outcome.stats.check_errors),
    )


def saved_run_summary(saved: SavedRun) -> dict[str, Any]:
    return {
        "crawl_run_id": saved.id,
        "status": saved.status,
        "pages": saved.stats.get("pages", 0),
        "failed_pages": len(saved.stats.get("failed_pages") or []),
        "already_saved": True,
    }


class CrawlHandler:
    def __init__(
        self, workspace_id: UUID, policy: NetworkPolicy | None = None, crawl: CrawlRunner = run_crawl_job
    ) -> None:
        self._workspace_id = workspace_id
        self._policy = policy or NetworkPolicy()
        self._crawl_job = crawl

    def __call__(self, job: Job, control: JobControl) -> dict[str, Any]:
        saved = optional_context_part(job, "saved_run", SavedRun, "saved_run")
        if saved is not None:
            return saved_run_summary(saved)
        presence = context_part(job, "presence", Presence, "presence")
        config = optional_context_part(job, "config", CrawlConfigContext, "crawl_config") or CrawlConfigContext()
        signals = optional_context_part(job, "signals", list[dict[str, Any]], "signals") or []
        secrets = profile_secrets(control, config.secret_refs)
        outcome = self._crawl(job, control, presence, config, signals, secrets)
        log_crawl(job, outcome)
        control.raise_if_cancelled()
        uploaded = upload_files(control, outcome)
        control.raise_if_cancelled()
        run_id = control.save("save_crawl_run", job, p_values=outcome.model_dump(mode="json"))
        return crawl_summary(run_id, outcome, uploaded)

    def _crawl(
        self,
        job: Job,
        control: JobControl,
        presence: Presence,
        config: CrawlConfigContext,
        signals: list[dict[str, Any]],
        secrets: dict[str, str],
    ) -> CrawlOutcome:
        try:
            return self._crawl_job(
                presence.url,
                config.model_dump(include={"default", "profile"}),
                secrets,
                signals,
                output_dir=control.work_dir,
                object_prefix=f"{self._workspace_id}/{job.id}",
                policy=self._policy,
                cancelled=control.cancelled.is_set,
            )
        except ConfigError as error:
            raise JobFailure(f"invalid_config: {error}", retry=False) from None
