from __future__ import annotations

from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass

from pydantic import BaseModel, ConfigDict

from ...environment import SettingsError, environment_values, secret_values, validated
from ..kind_setup import KindSetup


class ProviderSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    def masked_values(self) -> list[str]:
        return secret_values(self)


def missing_settings(name: str, variables: Iterable[str]) -> SettingsError:
    return SettingsError(f"missing settings for the {name} provider: {', '.join(variables)}")


@dataclass(frozen=True)
class ProviderPlugin[Config: ProviderSettings, Provider]:
    name: str
    enricher_kind: str | None
    settings_model: type[Config]
    environment: Mapping[str, str]
    build: Callable[[Config], Provider]

    def settings_from(self, environ: Mapping[str, str]) -> Config | None:
        values = environment_values(environ, self.environment)
        if not values:
            return None
        missing = [name for name, field in self.environment.items() if field not in values]
        if missing:
            raise missing_settings(self.name, missing)
        return validated(self.settings_model, values, self.environment)

    def optional(self, setup: KindSetup) -> Provider | None:
        settings = self.settings_from(setup.environ)
        if settings is None:
            return None
        setup.redactor.pin(*settings.masked_values())
        return self.build(settings)

    def required(self, setup: KindSetup) -> Provider:
        provider = self.optional(setup)
        if provider is None:
            raise missing_settings(self.name, self.environment)
        return provider
