from __future__ import annotations

from . import core, hu
from .contribution import PackContribution, contributed

PACKS: tuple[PackContribution, ...] = (core.CONTRIBUTION, hu.CONTRIBUTION)
REGISTRY_PROVIDERS = contributed(PACKS, lambda pack: pack.registry_providers)
ENRICH_PROVIDERS = contributed(PACKS, lambda pack: pack.enrich_providers)
