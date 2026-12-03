from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass

from ..redaction import Redactor
from ..settings import Settings


@dataclass(frozen=True)
class KindSetup:
    settings: Settings
    environ: Mapping[str, str]
    redactor: Redactor
