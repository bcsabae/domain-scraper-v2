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
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator, model_validator

from .environment import HttpUrl, loaded

JOB_KINDS = ("crawl", "backfill", "enrich", "registry", "send", "sync", "webhook", "purge")
DEFAULT_CONCURRENCY = {"crawl": 2}
FALLBACK_CONCURRENCY = 4
SERVICE_KEY_PREFIX = "sb_secret_"
SERVICE_ROLE = "service_role"
RENEWALS_PER_LEASE = 3
RENEW_TIMEOUT_SHARE = 0.5
MIN_LEASE_SECONDS = 30
DEFAULT_HEALTH_HOST = "127.0.0.1"
DEFAULT_HEALTH_PORT = 8080
SHUTDOWN_RELEASE_SECONDS = 10
SHUTDOWN_REPORT_JOIN_SECONDS = 5
CONTAINER_STOP_SECONDS = 60

HEALTH_ENVIRONMENT_FIELDS = {"HEALTH_HOST": "health_host", "HEALTH_PORT": "health_port"}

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
    "WORK_DIR": "work_dir",
} | HEALTH_ENVIRONMENT_FIELDS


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


def shutdown_seconds(grace_seconds: float) -> float:
    return grace_seconds + SHUTDOWN_RELEASE_SECONDS + SHUTDOWN_REPORT_JOIN_SECONDS


class HealthSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    health_host: str = DEFAULT_HEALTH_HOST
    health_port: int = Field(default=DEFAULT_HEALTH_PORT, ge=0, le=65535)


class Settings(HealthSettings):
    supabase_url: HttpUrl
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
    work_dir: Path = Field(default_factory=default_work_dir)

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

    @field_validator("shutdown_grace_seconds")
    @classmethod
    def _shutdown_within_container_stop(cls, value: float) -> float:
        if shutdown_seconds(value) >= CONTAINER_STOP_SECONDS:
            raise ValueError(
                f"grace + {SHUTDOWN_RELEASE_SECONDS} s releases + {SHUTDOWN_REPORT_JOIN_SECONDS} s final reports "
                f"must stay under the container stop timeout of {CONTAINER_STOP_SECONDS} s"
            )
        return value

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

    def secret_values(self) -> list[str]:
        return [value.get_secret_value() for value in vars(self).values() if isinstance(value, SecretStr)]


def load_settings(environ: Mapping[str, str]) -> Settings:
    return loaded(Settings, environ, ENVIRONMENT_FIELDS)


def load_health_settings(environ: Mapping[str, str]) -> HealthSettings:
    return loaded(HealthSettings, environ, HEALTH_ENVIRONMENT_FIELDS)
