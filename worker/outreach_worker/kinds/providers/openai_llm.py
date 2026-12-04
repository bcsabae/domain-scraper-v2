from __future__ import annotations

import json
from typing import Any

import httpx
from jsonschema import SchemaError, validators
from pydantic import Field, SecretStr

from ...environment import ServiceUrl
from ...handlers import JobControl, JobFailure
from ...models import ContractModel, Job
from ..enricher_context import Enricher, provider_config, writable_values
from ..prompt_images import screenshot_images
from ..prompt_inputs import crawl_run_of, filled_template, prompt_inputs
from .http_calls import call, json_object, provider_client, status_failure
from .plugin import ProviderPlugin, ProviderSettings

NAME = "openai_compatible_llm"
ENRICHER_KIND = "ai_prompt"
ENVIRONMENT = {"LLM_BASE_URL": "base_url", "LLM_API_KEY": "api_key"}
SERVICE = "llm"
COMPLETIONS_PATH = "/chat/completions"
TIMEOUT_SECONDS = 180
RESPONSE_FORMAT_NAME = "response"


class LlmSettings(ProviderSettings):
    base_url: ServiceUrl
    api_key: SecretStr


class LlmConfig(ContractModel):
    model: str = Field(min_length=1)
    system_prompt: str = Field(min_length=1)
    user_template: str = Field(min_length=1)
    inputs: list[str] = Field(default_factory=list)
    images: list[str] = Field(default_factory=list)
    response_schema: dict[str, Any] = Field(min_length=1)


def checked_schema(schema: dict[str, Any]) -> Any:
    validator_class = validators.validator_for(schema)
    try:
        validator_class.check_schema(schema)
    except SchemaError:
        raise JobFailure("invalid_enricher_config: response_schema", retry=False) from None
    return validator_class(schema)


def user_content(user_message: str, images: list[str]) -> str | list[dict[str, Any]]:
    if not images:
        return user_message
    return [{"type": "text", "text": user_message}] + [
        {"type": "image_url", "image_url": {"url": image}} for image in images
    ]


def chat_request(config: LlmConfig, user_message: str, images: list[str]) -> dict[str, Any]:
    return {
        "model": config.model,
        "messages": [
            {"role": "system", "content": config.system_prompt},
            {"role": "user", "content": user_content(user_message, images)},
        ],
        "response_format": {
            "type": "json_schema",
            "json_schema": {"name": RESPONSE_FORMAT_NAME, "schema": config.response_schema},
        },
    }


def invalid_output(detail: str) -> JobFailure:
    return JobFailure(f"llm_invalid_output: {detail}", retry=True)


def message_content(body: Any) -> str:
    try:
        content = body["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError):
        raise invalid_output("no message content") from None
    if not isinstance(content, str) or not content.strip():
        raise invalid_output("empty message content")
    return content


def parsed_output(content: str, validator: Any) -> dict[str, Any]:
    try:
        output = json.loads(content)
    except ValueError:
        raise invalid_output("content is not JSON") from None
    if not isinstance(output, dict):
        raise invalid_output("content is not a JSON object")
    error = next(iter(validator.iter_errors(output)), None)
    if error is not None:
        location = "/".join(str(part) for part in error.absolute_path) or "root"
        raise invalid_output(f"schema {error.validator} failed at {location}")
    return output


class LlmEnricher:
    def __init__(self, base_url: str, api_key: str, client: httpx.Client) -> None:
        self._url = f"{base_url}{COMPLETIONS_PATH}"
        self._api_key = api_key
        self._client = client

    @classmethod
    def from_settings(cls, settings: LlmSettings) -> LlmEnricher:
        return cls(settings.base_url, settings.api_key.get_secret_value(), provider_client(TIMEOUT_SECONDS))

    def __call__(self, job: Job, enricher: Enricher, control: JobControl) -> dict[str, Any]:
        config = provider_config(LlmConfig, enricher)
        validator = checked_schema(config.response_schema)
        user_message = filled_template(config.user_template, prompt_inputs(config.inputs, job, control))
        images = screenshot_images(config.images, crawl_run_of(job), control)
        control.raise_if_cancelled()
        response = call(
            self._client,
            SERVICE,
            "POST",
            self._url,
            json=chat_request(config, user_message, images),
            headers={"Authorization": f"Bearer {self._api_key}"},
        )
        if not response.is_success:
            raise status_failure(SERVICE, response.status_code)
        output = parsed_output(message_content(json_object(response, SERVICE)), validator)
        return {"values": writable_values(output, enricher.writes)}


PLUGIN = ProviderPlugin(NAME, ENRICHER_KIND, LlmSettings, ENVIRONMENT, LlmEnricher.from_settings)
