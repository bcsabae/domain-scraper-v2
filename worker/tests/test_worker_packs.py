from __future__ import annotations

import pytest

from outreach_worker.kinds.providers import anthropic_claude, hu_beszamolo, openai_llm, serpapi_maps
from outreach_worker.packs import ENRICH_PROVIDERS, PACKS, REGISTRY_PROVIDERS
from outreach_worker.packs.contribution import PackContribution, contributed


def test_the_provider_tables_are_derived_from_the_packs():
    assert [pack.name for pack in PACKS] == ["core", "hu"]
    assert REGISTRY_PROVIDERS == (hu_beszamolo.PLUGIN,)
    assert ENRICH_PROVIDERS == (anthropic_claude.PLUGIN, openai_llm.PLUGIN, serpapi_maps.PLUGIN)


def test_a_new_pack_only_adds_its_own_contribution():
    extra = PackContribution("extra", enrich_providers=(hu_beszamolo.PLUGIN,))
    assert contributed([*PACKS, extra], lambda pack: pack.enrich_providers) == (*ENRICH_PROVIDERS, hu_beszamolo.PLUGIN)


def test_two_packs_cannot_contribute_the_same_provider():
    twice = PackContribution("twice", registry_providers=(hu_beszamolo.PLUGIN,))
    with pytest.raises(ValueError, match="hu_beszamolo"):
        contributed([*PACKS, twice], lambda pack: pack.registry_providers)
