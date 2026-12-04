from __future__ import annotations

from ..kinds.providers import anthropic_claude, openai_llm, serpapi_maps
from .contribution import PackContribution

CONTRIBUTION = PackContribution(
    "core", enrich_providers=(anthropic_claude.PLUGIN, openai_llm.PLUGIN, serpapi_maps.PLUGIN)
)
