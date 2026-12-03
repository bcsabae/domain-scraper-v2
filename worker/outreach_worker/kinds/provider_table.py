from __future__ import annotations

from collections.abc import Sequence
from typing import Any, Protocol

from ..handlers import JobControl, JobFailure
from ..models import Job
from ..settings import Settings, SettingsError
from .enricher_context import Enricher
from .providers.plugin import ProviderPlugin


class EnricherProvider(Protocol):
    def __call__(self, job: Job, enricher: Enricher, control: JobControl) -> dict[str, Any]: ...


class ProviderTable:
    def __init__(self, entries: Sequence[tuple[ProviderPlugin[EnricherProvider], EnricherProvider]]) -> None:
        self._entries = {plugin.name: (plugin, provider) for plugin, provider in entries}

    @classmethod
    def configured(
        cls, settings: Settings, kind: str, plugins: Sequence[ProviderPlugin[EnricherProvider]]
    ) -> ProviderTable:
        entries = [(plugin, plugin.built(settings)) for plugin in plugins if plugin.configured(settings)]
        if not entries:
            variables = sorted(name for plugin in plugins for name in plugin.environment)
            raise SettingsError(f"the {kind} kind needs the settings of one of its providers: {', '.join(variables)}")
        return cls(entries)

    def provider_for(self, enricher: Enricher) -> EnricherProvider:
        if enricher.provider not in self._entries:
            raise JobFailure(f"provider_not_configured: {enricher.provider or 'none'}", retry=False)
        plugin, provider = self._entries[enricher.provider]
        if plugin.enricher_kind != enricher.kind:
            raise JobFailure(f"provider_kind_mismatch: {enricher.provider} serves {plugin.enricher_kind}", retry=False)
        return provider
