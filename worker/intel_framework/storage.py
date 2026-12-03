from __future__ import annotations

import re

from .config import SCREENSHOT_KIND_PATTERN

RAW_FILE_NAME = "pages.jsonl.gz"
SCREENSHOT_SUFFIX = ".jpg"
_PREFIX_PATTERN = r"^[A-Za-z0-9_-]+/[A-Za-z0-9_-]+$"


def screenshot_file_name(kind: str) -> str:
    if not re.fullmatch(SCREENSHOT_KIND_PATTERN, kind):
        raise ValueError(f"screenshot kind {kind!r} must match {SCREENSHOT_KIND_PATTERN}")
    return kind + SCREENSHOT_SUFFIX


def validate_object_prefix(prefix: str) -> str:
    if not re.fullmatch(_PREFIX_PATTERN, prefix):
        raise ValueError(f"object prefix {prefix!r} must be <workspace_id>/<job_id>")
    return prefix


def object_name(prefix: str, file_name: str) -> str:
    return f"{validate_object_prefix(prefix)}/{file_name}"
