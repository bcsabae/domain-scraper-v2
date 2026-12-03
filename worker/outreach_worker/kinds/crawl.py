from __future__ import annotations

from typing import Any
from uuid import UUID

from pydantic import Field, ValidationError

from crawl_job import run_crawl_job
from intel_framework import ConfigError, CrawlOutcome, NetworkPolicy

from ..client import CRAWL_BUCKET
from ..handlers import JobControl, JobFailure
from ..models import ContractModel, Job
from .secrets import read_required_secret


class Presence(ContractModel):
    id: UUID
    url: str = Field(min_length=1)


class CrawlConfigContext(ContractModel):
    default: dict[str, Any] = Field(default_factory=dict)
    profile: dict[str, Any] = Field(default_factory=dict)
    secret_refs: dict[str, str] = Field(default_factory=dict)


class CrawlContext(ContractModel):
    presence: Presence
    config: CrawlConfigContext = Field(default_factory=CrawlConfigContext)
    signals: list[dict[str, Any]] = Field(default_factory=list)


def crawl_context(job: Job) -> CrawlContext:
    if not job.context.get("presence"):
        raise JobFailure("presence_not_found", retry=False)
    try:
        return CrawlContext.model_validate(job.context)
    except ValidationError as error:
        raise JobFailure(f"invalid_crawl_context: {error.error_count()} errors", retry=False) from None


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


class CrawlHandler:
    def __init__(self, workspace_id: UUID, policy: NetworkPolicy | None = None) -> None:
        self._workspace_id = workspace_id
        self._policy = policy or NetworkPolicy()

    def __call__(self, job: Job, control: JobControl) -> dict[str, Any]:
        context = crawl_context(job)
        secrets = profile_secrets(control, context.config.secret_refs)
        outcome = self._crawl(job, control, context, secrets)
        control.raise_if_cancelled()
        uploaded = upload_files(control, outcome)
        control.raise_if_cancelled()
        run_id = control.rpc(
            "save_crawl_run",
            {"p_job_id": str(job.id), "p_worker": control.worker, "p_values": outcome.model_dump(mode="json")},
        )
        return crawl_summary(run_id, outcome, uploaded)

    def _crawl(self, job: Job, control: JobControl, context: CrawlContext, secrets: dict[str, str]) -> CrawlOutcome:
        try:
            return run_crawl_job(
                context.presence.url,
                context.config.model_dump(include={"default", "profile"}),
                secrets,
                context.signals,
                output_dir=control.work_dir,
                object_prefix=f"{self._workspace_id}/{job.id}",
                policy=self._policy,
            )
        except ConfigError as error:
            raise JobFailure(f"invalid_config: {error}", retry=False) from None
