from __future__ import annotations

from ..errors import Forbidden, NotFound
from ..handlers import JobControl, JobFailure


def read_required_secret(control: JobControl, ref: str, name: str) -> str:
    try:
        return control.read_secret(ref)
    except (Forbidden, NotFound):
        raise JobFailure(f"secret_unavailable: {name}", retry=False) from None
