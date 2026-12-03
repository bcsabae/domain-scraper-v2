from __future__ import annotations

import base64
import binascii
import json
import os
import socket
import tempfile
from collections.abc import Mapping
from pathlib import Path
from typing import Annotated
from urllib.parse import urlsplit
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, SecretStr, ValidationError, field_validator, model_validator

JOB_KINDS = ("crawl", "backfill", "enrich", "registry", "send", "sync", "webhook", "purge")
DEFAULT_CONCURRENCY = {"crawl": 2}
FALLBACK_CONCURRENCY = 4
SERVICE_KEY_PREFIX = "sb_secret_"
SERVICE_ROLE = "service_role"
RENEWALS_PER_LEASE = 3
RENEW_TIMEOUT_SHARE = 0.5
MIN_LEASE_SECONDS = 30

ENVIRONMENT_FIELDS = {
    "SUPABASE_URL": "supabase_url",
    "SUPABASE_PUBLISHABLE_KEY": "publishable_key",
    "WORKER_EMAIL": "worker_email",
    "WORKER_PASSWORD": "worker_password",
    "WORKSPACE_ID": "workspace_id",
    "WORKER_NAME": "worker_name",
    "WORKER_KINDS": "kinds",
    "WORKER_CONCURRENCY": "concurrency",
    "LEASE_SECONDS": "lease_seconds",
    "POLL_SECONDS": "poll_seconds",
    "SHUTDOWN_GRACE_SECONDS": "shutdown_grace_seconds",
    "HEALTH_HOST": "health_host",
    "HEALTH_PORT": "health_port",
    "WORK_DIR": "work_dir",
    "BESZAMOLO_URL": "beszamolo_url",
    "BESZAMOLO_USER": "beszamolo_user",
    "BESZAMOLO_PASSWORD": "beszamolo_password",
    "LLM_BASE_URL": "llm_base_url",
    "LLM_API_KEY": "llm_api_key",
    "SERPAPI_KEY": "serpapi_key",
    "GOOGLE_CLIENT_ID": "google_client_id",
    "GOOGLE_CLIENT_SECRET": "google_client_secret",
}


class SettingsError(Exception):
    pass


def default_worker_name() -> str:
    return f"{socket.gethostname()}-{os.getpid()}"


def default_work_dir() -> Path:
    return Path(tempfile.gettempdir()) / "outreach-worker"


def _split_list(value: str) -> list[str]:
    return [item.strip() for item in value.split(",") if item.strip()]


def _parse_concurrency(value: str) -> dict[str, int]:
    limits: dict[str, int] = {}
    for item in _split_list(value):
        kind, separator, count = item.partition("=")
        if not separator or not count.strip().isdigit():
            raise ValueError(f"expected kind=number, got {item!r}")
        limits[kind.strip()] = int(count)
    return limits


def _jwt_role(key: str) -> str | None:
    parts = key.split(".")
    if len(parts) != 3:
        return None
    try:
        claims = json.loads(base64.urlsafe_b64decode(parts[1] + "=" * (-len(parts[1]) % 4)))
    except (binascii.Error, ValueError):
        return None
    return claims.get("role") if isinstance(claims, dict) else None


def is_service_key(key: str) -> bool:
    return key.startswith(SERVICE_KEY_PREFIX) or _jwt_role(key) == SERVICE_ROLE


class Settings(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    supabase_url: str
    publishable_key: SecretStr
    worker_email: str = Field(min_length=3)
    worker_password: SecretStr
    workspace_id: UUID
    worker_name: str = Field(default_factory=default_worker_name, min_length=1)
    kinds: tuple[str, ...]
    concurrency: dict[str, Annotated[int, Field(ge=1)]] = Field(default_factory=dict)
    lease_seconds: int = Field(default=300, ge=MIN_LEASE_SECONDS)
    poll_seconds: float = Field(default=5, gt=0)
    shutdown_grace_seconds: float = Field(default=30, ge=0)
    health_host: str = "127.0.0.1"
    health_port: int = Field(default=8080, ge=0, le=65535)
    work_dir: Path = Field(default_factory=default_work_dir)
    beszamolo_url: str | None = None
    beszamolo_user: str | None = None
    beszamolo_password: SecretStr | None = None
    llm_base_url: str | None = None
    llm_api_key: SecretStr | None = None
    serpapi_key: SecretStr | None = None
    google_client_id: str | None = None
    google_client_secret: SecretStr | None = None

    @field_validator("supabase_url", "beszamolo_url", "llm_base_url")
    @classmethod
    def _http_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        parts = urlsplit(value)
        if parts.scheme not in ("http", "https") or not parts.netloc:
            raise ValueError("must be an http(s) URL")
        return value.rstrip("/")

    @field_validator("publishable_key")
    @classmethod
    def _not_service_key(cls, value: SecretStr) -> SecretStr:
        if is_service_key(value.get_secret_value()):
            raise ValueError("must be the publishable (anon) key, never the service key")
        return value

    @field_validator("worker_name")
    @classmethod
    def _trimmed_name(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("must not be blank")
        return value.strip()

    @field_validator("kinds", mode="before")
    @classmethod
    def _kind_list(cls, value: object) -> object:
        return tuple(_split_list(value)) if isinstance(value, str) else value

    @field_validator("kinds")
    @classmethod
    def _known_kinds(cls, value: tuple[str, ...]) -> tuple[str, ...]:
        if not value:
            raise ValueError("needs at least one job kind")
        unknown = sorted(set(value) - set(JOB_KINDS))
        if unknown:
            raise ValueError(f"unknown job kinds {unknown}; known: {list(JOB_KINDS)}")
        return tuple(dict.fromkeys(value))

    @field_validator("concurrency", mode="before")
    @classmethod
    def _concurrency_map(cls, value: object) -> object:
        return _parse_concurrency(value) if isinstance(value, str) else value

    @model_validator(mode="after")
    def _concurrency_for_claimed_kinds(self) -> Settings:
        extra = sorted(set(self.concurrency) - set(self.kinds))
        if extra:
            raise ValueError(f"WORKER_CONCURRENCY names kinds not in WORKER_KINDS: {extra}")
        return self

    def limits(self) -> dict[str, int]:
        return {
            kind: self.concurrency.get(kind, DEFAULT_CONCURRENCY.get(kind, FALLBACK_CONCURRENCY)) for kind in self.kinds
        }

    def renew_interval(self) -> float:
        return self.lease_seconds / RENEWALS_PER_LEASE

    def renew_timeout(self) -> float:
        return self.renew_interval() * RENEW_TIMEOUT_SHARE

    def require(self, *fields: str) -> None:
        names = {field: name for name, field in ENVIRONMENT_FIELDS.items()}
        missing = [names[field] for field in fields if getattr(self, field) is None]
        if missing:
            raise SettingsError(f"missing settings for the registered handlers: {', '.join(missing)}")

    def provider_secrets(self) -> list[str]:
        values = (self.beszamolo_password, self.llm_api_key, self.serpapi_key, self.google_client_secret)
        return [value.get_secret_value() for value in values if value is not None]


def _describe(error: ValidationError) -> str:
    names = {field: name for name, field in ENVIRONMENT_FIELDS.items()}
    lines = []
    for item in error.errors(include_input=False, include_url=False):
        location = item["loc"][0] if item["loc"] else ""
        lines.append(f"{names.get(str(location), 'settings')}: {item['msg']}")
    return "; ".join(lines)


def load_settings(environ: Mapping[str, str]) -> Settings:
    values = {field: environ[name] for name, field in ENVIRONMENT_FIELDS.items() if environ.get(name, "").strip()}
    try:
        return Settings.model_validate(values)
    except ValidationError as error:
        raise SettingsError(_describe(error)) from None
