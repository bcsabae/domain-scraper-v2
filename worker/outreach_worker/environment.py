from __future__ import annotations

import ipaddress
from collections.abc import Mapping
from typing import Annotated
from urllib.parse import urlsplit

from pydantic import AfterValidator, BaseModel, SecretStr, ValidationError

from crawl_engine.validation import validation_summary

HTTPS = "https"
HTTP = "http"
LOCAL_HOST_NAMES = frozenset({"localhost", "host.docker.internal"})


class SettingsError(Exception):
    pass


def is_local_host(host: str) -> bool:
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return host.lower() in LOCAL_HOST_NAMES or "." not in host.rstrip(".")


def service_url(value: str) -> str:
    parts = urlsplit(value)
    if parts.scheme not in (HTTPS, HTTP) or not parts.hostname:
        raise ValueError("must be an http(s) URL")
    if parts.scheme == HTTP and not is_local_host(parts.hostname):
        raise ValueError("must be https unless the host is loopback, host.docker.internal or a single-label name")
    return value.rstrip("/")


ServiceUrl = Annotated[str, AfterValidator(service_url)]


def environment_values(environ: Mapping[str, str], variables: Mapping[str, str]) -> dict[str, str]:
    return {field: environ[name] for name, field in variables.items() if environ.get(name, "").strip()}


def secret_values(model: BaseModel) -> list[str]:
    return [value.get_secret_value() for value in vars(model).values() if isinstance(value, SecretStr)]


def validated[Model: BaseModel](model: type[Model], values: Mapping[str, str], variables: Mapping[str, str]) -> Model:
    try:
        return model.model_validate(dict(values))
    except ValidationError as error:
        raise SettingsError(validation_summary(error, {field: name for name, field in variables.items()})) from None


def loaded[Model: BaseModel](model: type[Model], environ: Mapping[str, str], variables: Mapping[str, str]) -> Model:
    return validated(model, environment_values(environ, variables), variables)
