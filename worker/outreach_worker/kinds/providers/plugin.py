from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from ...settings import Settings


@dataclass(frozen=True)
class ProviderPlugin[Provider]:
    name: str
    enricher_kind: str | None
    environment: Mapping[str, str]
    build: Callable[[Settings], Provider]

    @property
    def required_settings(self) -> tuple[str, ...]:
        return tuple(self.environment.values())

    def configured(self, settings: Settings) -> bool:
        return any(getattr(settings, field) is not None for field in self.required_settings)

    def built(self, settings: Settings) -> Provider:
        settings.require(*self.required_settings)
        return self.build(settings)
