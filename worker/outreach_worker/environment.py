from __future__ import annotations

from collections.abc import Mapping
from typing import Annotated
from urllib.parse import urlsplit

from pydantic import AfterValidator, BaseModel, ValidationError


class SettingsError(Exception):
    pass


def http_url(value: str) -> str:
    parts = urlsplit(value)
    if parts.scheme not in ("http", "https") or not parts.netloc:
        raise ValueError("must be an http(s) URL")
    return value.rstrip("/")


HttpUrl = Annotated[str, AfterValidator(http_url)]


def environment_values(environ: Mapping[str, str], variables: Mapping[str, str]) -> dict[str, str]:
    return {field: environ[name] for name, field in variables.items() if environ.get(name, "").strip()}


def _described(error: ValidationError, variables: Mapping[str, str]) -> str:
    names = {field: name for name, field in variables.items()}
    lines = []
    for item in error.errors(include_input=False, include_url=False):
        location = item["loc"][0] if item["loc"] else ""
        lines.append(f"{names.get(str(location), 'settings')}: {item['msg']}")
    return "; ".join(lines)


def validated[Model: BaseModel](model: type[Model], values: Mapping[str, str], variables: Mapping[str, str]) -> Model:
    try:
        return model.model_validate(dict(values))
    except ValidationError as error:
        raise SettingsError(_described(error, variables)) from None


def loaded[Model: BaseModel](model: type[Model], environ: Mapping[str, str], variables: Mapping[str, str]) -> Model:
    return validated(model, environment_values(environ, variables), variables)
