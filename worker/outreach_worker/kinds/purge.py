from __future__ import annotations

from typing import Any

from ..client import CRAWL_BUCKET
from ..handlers import JobControl, JobFailure
from ..models import Job


def purge_objects(job: Job) -> list[str]:
    objects = job.payload.get("objects")
    if not isinstance(objects, list) or not all(isinstance(name, str) and name for name in objects):
        raise JobFailure("invalid_purge_objects", retry=False)
    return objects


def purge(job: Job, control: JobControl) -> dict[str, Any]:
    objects = purge_objects(job)
    if not objects:
        return {"deleted": 0}
    return {"deleted": len(control.delete(CRAWL_BUCKET, objects))}
