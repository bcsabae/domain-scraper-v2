from __future__ import annotations

from collections.abc import Callable

MAX_FAILURE_LENGTH = 300
BLANK_FAILURE = "handler_failed"


def failure_text(text: str, redact: Callable[[str], str]) -> str:
    return redact(text.strip() or BLANK_FAILURE)[:MAX_FAILURE_LENGTH]


def describe_exception(error: BaseException) -> str:
    message = str(error).strip()
    return f"{type(error).__name__}: {message}" if message else type(error).__name__
