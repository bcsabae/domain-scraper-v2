from __future__ import annotations

from ..kinds.providers import openai_llm, serpapi_maps
from .contribution import PackContribution

CONTRIBUTION = PackContribution("core", enrich_providers=(openai_llm.PLUGIN, serpapi_maps.PLUGIN))
