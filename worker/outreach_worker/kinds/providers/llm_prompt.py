from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from jsonschema import SchemaError, validators
from pydantic import Field

from ...handlers import JobControl, JobFailure
from ...models import ContractModel, Job
from ..enricher_context import Enricher, writable_values
from ..prompt_images import screenshot_images
from ..prompt_inputs import crawl_run_of, filled_template, prompt_inputs


class LlmConfig(ContractModel):
    model: str = Field(min_length=1)
    system_prompt: str = Field(min_length=1)
    user_template: str = Field(min_length=1)
    inputs: list[str] = Field(default_factory=list)
    images: list[str] = Field(default_factory=list)
    response_schema: dict[str, Any] = Field(min_length=1)


@dataclass(frozen=True)
class Prompt:
    user_message: str
    images: list[str]


def built_prompt(config: LlmConfig, job: Job, control: JobControl) -> Prompt:
    user_message = filled_template(config.user_template, prompt_inputs(config.inputs, job, control))
    return Prompt(user_message, screenshot_images(config.images, crawl_run_of(job), control))


def checked_schema(schema: dict[str, Any]) -> Any:
    validator_class = validators.validator_for(schema)
    try:
        validator_class.check_schema(schema)
    except SchemaError:
        raise JobFailure("invalid_enricher_config: response_schema", retry=False) from None
    return validator_class(schema)


def invalid_output(detail: str) -> JobFailure:
    return JobFailure(f"llm_invalid_output: {detail}", retry=True)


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


def answered_values(
    config: LlmConfig, enricher: Enricher, job: Job, control: JobControl, answer: Callable[[Prompt], str]
) -> dict[str, Any]:
    validator = checked_schema(config.response_schema)
    prompt = built_prompt(config, job, control)
    control.raise_if_cancelled()
    output = parsed_output(answer(prompt), validator)
    return {"values": writable_values(output, enricher.writes)}
