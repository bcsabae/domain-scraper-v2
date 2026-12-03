from __future__ import annotations

import re
from collections.abc import Iterable, Mapping, Sequence
from typing import Any, Literal

from pydantic import Field, ValidationError, model_validator

from .config import ConfigError
from .models import CrawlResult, Page
from .strict import StrictModel
from .validation import validation_summary


class Signal(StrictModel):
    id: str
    name: str = Field(min_length=1)
    field_key: str = Field(min_length=1)
    kind: Literal["contains", "contains_any", "pattern"]
    value: str | list[str]
    target: Literal["html", "text"]
    fails_run: bool = False

    @model_validator(mode="after")
    def _value_matches_kind(self) -> Signal:
        if self.kind == "contains_any":
            if not isinstance(self.value, list) or not self.value or not all(self.value):
                raise ValueError("contains_any needs a non-empty list of non-empty strings")
        elif not isinstance(self.value, str) or not self.value:
            raise ValueError(f"{self.kind} needs a non-empty string")
        if self.kind == "pattern":
            try:
                re.compile(self.value)
            except re.error as exc:
                raise ValueError(f"invalid pattern: {exc}") from exc
        return self

    def matches_page(self, page: Page) -> bool:
        target = page.parsed_text if self.target == "text" else page.raw_html
        if self.kind == "contains":
            return self.value in target
        if self.kind == "contains_any":
            return any(needle in target for needle in self.value)
        return re.search(self.value, target, re.IGNORECASE) is not None


def parse_signals(raw: Iterable[Mapping[str, Any]]) -> list[Signal]:
    signals: list[Signal] = []
    for item in raw:
        try:
            signals.append(Signal.model_validate(item))
        except ValidationError as exc:
            raise ConfigError(f"invalid signal {item.get('name')!r}: {validation_summary(exc)}") from exc
    return signals


def evaluate_signals(crawl: CrawlResult, signals: Sequence[Signal]) -> dict[str, bool]:
    return {signal.name: any(signal.matches_page(page) for page in crawl.pages) for signal in signals}


def blocking_signals(signals: Sequence[Signal], values: Mapping[str, bool]) -> list[str]:
    return [signal.name for signal in signals if signal.fails_run and values.get(signal.name)]
