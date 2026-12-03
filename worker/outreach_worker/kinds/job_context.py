from __future__ import annotations

from typing import Any

from pydantic import TypeAdapter, ValidationError

from crawl_engine.validation import validation_summary

from ..handlers import JobFailure
from ..models import Job


def _validated[Shape](value: Any, shape: type[Shape], name: str) -> Shape:
    try:
        return TypeAdapter(shape).validate_python(value)
    except ValidationError as error:
        raise JobFailure(f"invalid_{name}_context: {validation_summary(error)}", retry=False) from None


def context_part[Shape](job: Job, key: str, shape: type[Shape], name: str) -> Shape:
    value = job.context.get(key)
    if value is None:
        raise JobFailure(f"{name}_not_found", retry=False)
    return _validated(value, shape, name)


def optional_context_part[Shape](job: Job, key: str, shape: type[Shape], name: str) -> Shape | None:
    value = job.context.get(key)
    return None if value is None else _validated(value, shape, name)
