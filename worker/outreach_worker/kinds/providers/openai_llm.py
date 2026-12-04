from __future__ import annotations

from typing import Any

import httpx
from pydantic import SecretStr

from ...environment import ServiceUrl
from ...handlers import JobControl
from ...models import Job
from ..enricher_context import Enricher, provider_config
from .http_calls import call, json_object, provider_client, status_failure
from .llm_prompt import LlmConfig, Prompt, answered_values, invalid_output
from .plugin import ProviderPlugin, ProviderSettings

NAME = "openai_compatible_llm"
ENRICHER_KIND = "ai_prompt"
ENVIRONMENT = {"LLM_BASE_URL": "base_url", "LLM_API_KEY": "api_key"}
SERVICE = "llm"
COMPLETIONS_PATH = "/chat/completions"
TIMEOUT_SECONDS = 180
RESPONSE_FORMAT_NAME = "response"
JPEG_DATA_URI_PREFIX = "data:image/jpeg;base64,"


class LlmSettings(ProviderSettings):
    base_url: ServiceUrl
    api_key: SecretStr


def user_content(prompt: Prompt) -> str | list[dict[str, Any]]:
    if not prompt.images:
        return prompt.user_message
    return [{"type": "text", "text": prompt.user_message}] + [
        {"type": "image_url", "image_url": {"url": JPEG_DATA_URI_PREFIX + image}} for image in prompt.images
    ]


def chat_request(config: LlmConfig, prompt: Prompt) -> dict[str, Any]:
    return {
        "model": config.model,
        "messages": [
            {"role": "system", "content": config.system_prompt},
            {"role": "user", "content": user_content(prompt)},
        ],
        "response_format": {
            "type": "json_schema",
            "json_schema": {"name": RESPONSE_FORMAT_NAME, "schema": config.response_schema},
        },
    }


def message_content(body: Any) -> str:
    try:
        content = body["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError):
        raise invalid_output("no message content") from None
    if not isinstance(content, str) or not content.strip():
        raise invalid_output("empty message content")
    return content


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
        return answered_values(config, enricher, job, control, lambda prompt: self._answer(config, prompt))

    def _answer(self, config: LlmConfig, prompt: Prompt) -> str:
        response = call(
            self._client,
            SERVICE,
            "POST",
            self._url,
            json=chat_request(config, prompt),
            headers={"Authorization": f"Bearer {self._api_key}"},
        )
        if not response.is_success:
            raise status_failure(SERVICE, response.status_code)
        return message_content(json_object(response, SERVICE))


PLUGIN = ProviderPlugin(NAME, ENRICHER_KIND, LlmSettings, ENVIRONMENT, LlmEnricher.from_settings)
