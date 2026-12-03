from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from ..environment import SettingsError
from ..handlers import JobFailure
from .enricher_context import Enricher
from .kind_setup import KindSetup
from .providers.plugin import ProviderPlugin


class ProviderTable[Provider]:
    def __init__(self, entries: Sequence[tuple[ProviderPlugin[Any, Provider], Provider]]) -> None:
        self._entries = {plugin.name: (plugin, provider) for plugin, provider in entries}

    @classmethod
    def configured(
        cls, setup: KindSetup, kind: str, plugins: Sequence[ProviderPlugin[Any, Provider]]
    ) -> ProviderTable[Provider]:
        entries = [(plugin, provider) for plugin in plugins if (provider := plugin.optional(setup)) is not None]
        if not entries:
            variables = sorted(name for plugin in plugins for name in plugin.environment)
            raise SettingsError(f"the {kind} kind needs the settings of one of its providers: {', '.join(variables)}")
        return cls(entries)

    def provider_for(self, enricher: Enricher) -> Provider:
        if enricher.provider not in self._entries:
            raise JobFailure(f"provider_not_configured: {enricher.provider or 'none'}", retry=False)
        plugin, provider = self._entries[enricher.provider]
        if plugin.enricher_kind != enricher.kind:
            raise JobFailure(f"provider_kind_mismatch: {enricher.provider} serves {plugin.enricher_kind}", retry=False)
        return provider
