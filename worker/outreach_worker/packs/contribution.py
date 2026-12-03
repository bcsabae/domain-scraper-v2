from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any

from ..kinds.providers.plugin import ProviderPlugin

Plugins = tuple[ProviderPlugin[Any, Any], ...]


@dataclass(frozen=True)
class PackContribution:
    name: str
    registry_providers: Plugins = ()
    enrich_providers: Plugins = ()


def contributed(packs: Sequence[PackContribution], part: Callable[[PackContribution], Plugins]) -> Plugins:
    plugins = tuple(plugin for pack in packs for plugin in part(pack))
    names = [plugin.name for plugin in plugins]
    duplicates = sorted({name for name in names if names.count(name) > 1})
    if duplicates:
        raise ValueError(f"providers contributed by more than one pack: {duplicates}")
    return plugins
