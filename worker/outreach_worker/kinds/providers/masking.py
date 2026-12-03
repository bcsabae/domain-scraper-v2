from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager

from ...failures import describe_exception
from ...handlers import JobCancelled, JobFailure
from ...redaction import Redactor


class SecretMask:
    def __init__(self, *secrets: str | None) -> None:
        self._secrets = tuple(secret for secret in secrets if secret)

    def redactor(self) -> Redactor:
        redactor = Redactor()
        redactor.add(*self._secrets)
        return redactor


@contextmanager
def masked_failures(redactor: Redactor) -> Iterator[Redactor]:
    try:
        yield redactor
    except JobCancelled:
        raise
    except JobFailure as failure:
        raise JobFailure(redactor.redact(failure.reason), failure.retry) from None
    except Exception as error:
        raise JobFailure(redactor.redact(describe_exception(error)), retry=True) from None
