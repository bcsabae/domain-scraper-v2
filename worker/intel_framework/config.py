from __future__ import annotations

import logging
import re
from collections.abc import Collection, Mapping
from typing import Annotated, Any, Literal

from pydantic import Field, ValidationError, field_validator, model_validator

from .proxy_wire import ProxyProtocolError, Upstream
from .storage import validate_screenshot_kind
from .strict import StrictModel

logger = logging.getLogger(__name__)

REDACTED = "[redacted]"
SECRET_PATHS: dict[str, tuple[str, str]] = {"proxy_url": ("crawl", "proxy_url")}


class ConfigError(Exception):
    pass


def _require_regexes(patterns: list[str]) -> list[str]:
    for pattern in patterns:
        try:
            re.compile(pattern)
        except re.error as exc:
            raise ValueError(f"invalid regular expression {pattern!r}: {exc}") from exc
    return patterns


class CrawlConfig(StrictModel):
    max_depth: int = Field(3, ge=0)
    max_pages: int = Field(100, ge=1)
    request_timeout: float = Field(5, gt=0)
    run_deadline_seconds: int | None = Field(None, ge=1)
    user_agent: str = "Mozilla/5.0 (compatible; IntelBot/1.0)"
    follow_subdomains: bool = False
    strip_query_strings: bool = False
    fetch_strategy: Literal["auto", "httpx", "playwright"] = "auto"
    playwright_browser: Literal["chromium"] = "chromium"
    stealth_mode: bool = True
    page_load_wait: Literal["load", "domcontentloaded", "networkidle", "commit"] = "networkidle"
    request_delay_ms: list[int] = Field(default_factory=lambda: [500, 1500], min_length=2, max_length=2)
    proxy_url: str | None = None
    exclude_patterns: list[str] = Field(default_factory=list)
    preferred_paths: list[str] = Field(default_factory=list)
    preferred_budget: int = Field(0, ge=0)
    max_visits_per_path: int | None = Field(None, ge=1)
    load_iframes: bool = True
    skip_extensions: list[str] = Field(
        default_factory=lambda: [
            ".pdf",
            ".jpg",
            ".jpeg",
            ".png",
            ".gif",
            ".svg",
            ".zip",
            ".xls",
            ".xlsx",
            ".doc",
            ".docx",
        ]
    )
    screenshots: list[str] = Field(default_factory=lambda: ["home"])

    @field_validator("exclude_patterns", "preferred_paths")
    @classmethod
    def _patterns_compile(cls, patterns: list[str]) -> list[str]:
        return _require_regexes(patterns)

    @field_validator("screenshots")
    @classmethod
    def _screenshot_kinds_are_safe(cls, kinds: list[str]) -> list[str]:
        return [validate_screenshot_kind(kind) for kind in kinds]

    @field_validator("proxy_url")
    @classmethod
    def _proxy_is_http(cls, proxy_url: str | None) -> str | None:
        if proxy_url is not None:
            try:
                Upstream.parse(proxy_url)
            except ProxyProtocolError as exc:
                raise ValueError(str(exc)) from exc
        return proxy_url

    @field_validator("request_delay_ms")
    @classmethod
    def _delay_is_range(cls, delay: list[int]) -> list[int]:
        if delay[0] < 0 or delay[0] > delay[1]:
            raise ValueError("must be [min, max] with 0 <= min <= max")
        return delay

    @model_validator(mode="after")
    def _budget_below_max_pages(self) -> CrawlConfig:
        if self.preferred_budget >= self.max_pages:
            raise ValueError("preferred_budget must be < max_pages")
        return self


class ContactsConfig(StrictModel):
    generic_prefixes: list[str] = Field(
        default_factory=lambda: ["info", "hello", "contact", "support", "sales", "admin", "office"]
    )
    excluded_domains: list[str] = Field(default_factory=list)


class ClassificationRule(StrictModel):
    pattern: str
    type: str

    @field_validator("pattern")
    @classmethod
    def _pattern_compiles(cls, pattern: str) -> str:
        return _require_regexes([pattern])[0]


class PageClassificationConfig(StrictModel):
    rules: list[ClassificationRule] = Field(
        default_factory=lambda: [
            ClassificationRule(pattern=r"/(imprint|impressum)", type="imprint"),
            ClassificationRule(pattern=r"/(about|about-us)", type="about"),
            ClassificationRule(pattern=r"/(team|our-team)", type="team"),
            ClassificationRule(pattern=r"/(privacy)", type="privacy"),
            ClassificationRule(pattern=r"/(contact)", type="contact"),
            ClassificationRule(pattern=r"/(terms)", type="terms"),
        ]
    )
    title_keywords: dict[str, list[str]] = Field(
        default_factory=lambda: {
            "imprint": ["imprint", "impressum"],
            "about": ["about us"],
            "team": ["team"],
        }
    )
    default_type: str = "other"
    home_paths: list[str] = Field(default_factory=lambda: ["/", ""])


class EngineConfig(StrictModel):
    crawl: CrawlConfig = Field(default_factory=CrawlConfig)
    contacts: ContactsConfig = Field(default_factory=ContactsConfig)
    page_classification: PageClassificationConfig = Field(default_factory=PageClassificationConfig)
    checks: dict[str, bool] = Field(default_factory=dict)
    facts: dict[str, Annotated[str, Field(min_length=1)]] = Field(default_factory=dict)

    def enabled_checks(self) -> list[str]:
        return [name for name, enabled in self.checks.items() if enabled]

    def redacted(self) -> dict[str, Any]:
        dumped = self.model_dump(mode="json")
        for section, key in SECRET_PATHS.values():
            if dumped[section][key] is not None:
                dumped[section][key] = REDACTED
        return dumped


DEFAULTS: dict[str, Any] = EngineConfig().model_dump(mode="json")


def deep_merge(base: Mapping[str, Any], override: Mapping[str, Any]) -> dict[str, Any]:
    result = dict(base)
    for key, value in override.items():
        if isinstance(result.get(key), Mapping) and isinstance(value, Mapping):
            result[key] = deep_merge(result[key], value)
        else:
            result[key] = value
    return result


def _secrets_layer(secrets: Mapping[str, str]) -> dict[str, Any]:
    layer: dict[str, Any] = {}
    for key, value in secrets.items():
        if key not in SECRET_PATHS:
            raise ConfigError(f"unknown secret: {key}")
        section, field = SECRET_PATHS[key]
        layer.setdefault(section, {})[field] = value
    return layer


def _require_mapping(name: str, value: Any) -> Mapping[str, Any]:
    if not isinstance(value, Mapping):
        raise ConfigError(f"{name} must be an object")
    return value


def _format_validation_error(exc: ValidationError) -> str:
    return "; ".join(
        f"{'.'.join(str(part) for part in error['loc']) or 'config'}: {error['msg']}" for error in exc.errors()
    )


def _clamp_preferred_budget(merged: dict[str, Any]) -> dict[str, Any]:
    crawl = merged.get("crawl")
    if not isinstance(crawl, Mapping):
        return merged
    budget, max_pages = crawl.get("preferred_budget"), crawl.get("max_pages")
    if type(budget) is int and type(max_pages) is int and max_pages >= 1 and budget >= max_pages:
        logger.warning("preferred_budget %d clamped to max_pages - 1 (%d)", budget, max_pages - 1)
        return deep_merge(merged, {"crawl": {"preferred_budget": max_pages - 1}})
    return merged


def resolve_config(
    default: Mapping[str, Any],
    profile: Mapping[str, Any],
    secrets: Mapping[str, str],
    known_checks: Collection[str],
    default_checks: Collection[str] = (),
) -> EngineConfig:
    merged = deep_merge(DEFAULTS, {"checks": dict.fromkeys(default_checks, True)})
    for name, layer in (("default", default), ("profile", profile)):
        merged = deep_merge(merged, _require_mapping(name, layer))
    merged = _clamp_preferred_budget(deep_merge(merged, _secrets_layer(secrets)))
    try:
        config = EngineConfig.model_validate(merged)
    except ValidationError as exc:
        raise ConfigError(_format_validation_error(exc)) from exc
    unknown = sorted(set(config.checks) - set(known_checks))
    if unknown:
        raise ConfigError(f"unknown checks: {', '.join(unknown)}")
    return config
