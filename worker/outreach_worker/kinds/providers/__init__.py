from __future__ import annotations

from . import gmail, hu_beszamolo, openai_llm, serpapi_maps

PROVIDER_PLUGINS = (hu_beszamolo.PLUGIN, openai_llm.PLUGIN, serpapi_maps.PLUGIN, gmail.PLUGIN)
PROVIDER_ENVIRONMENT = {name: field for plugin in PROVIDER_PLUGINS for name, field in plugin.environment.items()}
