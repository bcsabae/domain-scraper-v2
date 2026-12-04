from __future__ import annotations

from typing import Any, Literal

import anthropic
import httpx2
from pydantic import Field, SecretStr

from ...handlers import JobControl, JobFailure
from ...models import Job
from ..enricher_context import Enricher, provider_config
from .http_calls import status_failure, unreachable
from .llm_prompt import LlmConfig, Prompt, answered_values, invalid_output
from .plugin import ProviderPlugin, ProviderSettings

NAME = "anthropic_claude"
ENRICHER_KIND = "ai_prompt"
ENVIRONMENT = {"ANTHROPIC_API_KEY": "api_key"}
SERVICE = "claude"
API_BASE_URL = "https://api.anthropic.com"
TIMEOUT_SECONDS = 600
CONNECT_TIMEOUT_SECONDS = 5
FALLBACK_BETA = "server-side-fallback-2026-07-01"
JPEG_MEDIA_TYPE = "image/jpeg"
TRUNCATING_STOPS = ("max_tokens", "model_context_window_exceeded")


class ClaudeSettings(ProviderSettings):
    api_key: SecretStr


class ClaudeConfig(LlmConfig):
    effort: Literal["low", "medium", "high", "xhigh", "max"] | None = None
    max_tokens: int = Field(default=16000, ge=1, le=128000)
    fallbacks: bool = True


def claude_client(api_key: str, transport: httpx2.BaseTransport | None = None) -> anthropic.Anthropic:
    return anthropic.Anthropic(
        api_key=api_key,
        base_url=API_BASE_URL,
        max_retries=0,
        timeout=anthropic.Timeout(TIMEOUT_SECONDS, connect=CONNECT_TIMEOUT_SECONDS),
        http_client=anthropic.DefaultHttpxClient(trust_env=False, follow_redirects=False, transport=transport),
    )


def user_content(prompt: Prompt) -> list[dict[str, Any]]:
    images = [
        {"type": "image", "source": {"type": "base64", "media_type": JPEG_MEDIA_TYPE, "data": image}}
        for image in prompt.images
    ]
    return [*images, {"type": "text", "text": prompt.user_message}]


def output_config(config: ClaudeConfig) -> dict[str, Any]:
    output: dict[str, Any] = {"format": {"type": "json_schema", "schema": config.response_schema}}
    if config.effort is not None:
        output["effort"] = config.effort
    return output


def message_request(config: ClaudeConfig, prompt: Prompt) -> dict[str, Any]:
    request: dict[str, Any] = {
        "model": config.model,
        "max_tokens": config.max_tokens,
        "system": config.system_prompt,
        "messages": [{"role": "user", "content": user_content(prompt)}],
        "output_config": output_config(config),
    }
    if config.fallbacks:
        request |= {"betas": [FALLBACK_BETA], "fallbacks": "default"}
    return request


def final_model_blocks(content: list[Any]) -> list[Any]:
    switches = [index for index, block in enumerate(content) if block.type == "fallback"]
    return content[switches[-1] + 1 :] if switches else content


def answer_text(message: Any) -> str:
    if message.stop_reason == "refusal":
        category = getattr(message.stop_details, "category", None) or "unspecified"
        raise JobFailure(f"{SERVICE}_refused: {category}", retry=False)
    if message.stop_reason in TRUNCATING_STOPS:
        raise JobFailure(f"{SERVICE}_output_truncated: {message.stop_reason}", retry=False)
    text = "".join(block.text for block in final_model_blocks(message.content) if block.type == "text")
    if not text.strip():
        raise invalid_output("empty message content")
    return text


class ClaudeEnricher:
    def __init__(self, client: anthropic.Anthropic) -> None:
        self._client = client

    @classmethod
    def from_settings(cls, settings: ClaudeSettings) -> ClaudeEnricher:
        return cls(claude_client(settings.api_key.get_secret_value()))

    def __call__(self, job: Job, enricher: Enricher, control: JobControl) -> dict[str, Any]:
        config = provider_config(ClaudeConfig, enricher)
        return answered_values(config, enricher, job, control, lambda prompt: self._answer(config, prompt))

    def _answer(self, config: ClaudeConfig, prompt: Prompt) -> str:
        try:
            message = self._client.beta.messages.create(**message_request(config, prompt))
        except anthropic.APIStatusError as error:
            raise status_failure(SERVICE, error.status_code) from None
        except anthropic.APIConnectionError as error:
            raise unreachable(SERVICE, error) from None
        return answer_text(message)


PLUGIN = ProviderPlugin(NAME, ENRICHER_KIND, ClaudeSettings, ENVIRONMENT, ClaudeEnricher.from_settings)
