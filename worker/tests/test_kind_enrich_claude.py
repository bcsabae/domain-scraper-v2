from __future__ import annotations

import base64
import json
from pathlib import Path

import anthropic
import httpx2
import pytest

from outreach_worker.handlers import JobFailure
from outreach_worker.kinds.enricher_context import enricher_of
from outreach_worker.kinds.providers.anthropic_claude import ClaudeEnricher, claude_client
from tests.kind_fakes import handler_control
from tests.pack import SEED_SQL
from tests.provider_fakes import enricher
from tests.worker_fakes import FakeApi, make_job

HOME_SHOT = "ws/crawl-job/home.jpg"
HOME_JPEG = b"\xff\xd8\xff\xe0home"
SCHEMA = {
    "type": "object",
    "properties": {"is_serious": {"type": "boolean"}, "profile": {"type": "string"}},
    "required": ["is_serious"],
    "additionalProperties": False,
}
CONFIG = {
    "provider": "anthropic_claude",
    "model": "claude-opus-5-5",
    "system_prompt": "Qualify this lead.",
    "inputs": ["name"],
    "user_template": "Company: {{name}}",
    "response_schema": SCHEMA,
}
WRITES = ["is_serious", "profile"]
SHOTS = [{"url": "https://shop.example/", "kind": "home", "path": HOME_SHOT, "w": 1280, "h": 800}]


def message(content: list[dict], stop_reason: str = "end_turn", stop_details: dict | None = None) -> dict:
    return {
        "id": "msg_1",
        "type": "message",
        "role": "assistant",
        "model": "claude-opus-5-5",
        "content": content,
        "stop_reason": stop_reason,
        "stop_sequence": None,
        "stop_details": stop_details,
        "usage": {"input_tokens": 900, "output_tokens": 20},
    }


def text_answer(text: str) -> dict:
    return message([{"type": "text", "text": text}])


class FakeClaude:
    def __init__(self, response: httpx2.Response | Exception) -> None:
        self.requests: list[httpx2.Request] = []
        self._response = response

    def handle(self, request: httpx2.Request) -> httpx2.Response:
        self.requests.append(request)
        if isinstance(self._response, Exception):
            raise self._response
        return self._response

    def client(self) -> anthropic.Anthropic:
        return claude_client("sk-ant-test", transport=httpx2.MockTransport(self.handle))

    def body(self) -> dict:
        return json.loads(self.requests[-1].content)


def ai_job(config: dict = CONFIG, screenshots: list | None = None):
    crawl_run = {"id": "run-1", "raw_path": None, "extracts": {}, "screenshots": screenshots or []}
    context = {
        "enricher": enricher("ai_prompt", config, WRITES),
        "company": {"name": "Minta Shop", "country": "HU"},
        "crawl_run": crawl_run,
    }
    return make_job("enrich", context=context, company_id="5d1c0a52-0000-4000-8000-000000000001")


def run(fake: FakeClaude, job, tmp_path: Path, objects: dict | None = None) -> dict:
    control = handler_control(FakeApi(objects=objects or {}), tmp_path / "work")
    return ClaudeEnricher(fake.client())(job, enricher_of(job), control)


def failure_of(fake: FakeClaude, job, tmp_path: Path) -> JobFailure:
    with pytest.raises(JobFailure) as raised:
        run(fake, job, tmp_path)
    return raised.value


def test_sends_a_structured_request_with_images_first_and_returns_writable_values(tmp_path: Path) -> None:
    fake = FakeClaude(httpx2.Response(200, json=text_answer('{"is_serious": true, "profile": "tiles"}')))
    config = CONFIG | {"images": ["home"]}
    result = run(fake, ai_job(config, SHOTS), tmp_path, {HOME_SHOT: HOME_JPEG})
    assert fake.requests[-1].url.path.endswith("/v1/messages")
    assert fake.requests[-1].headers["anthropic-beta"] == "server-side-fallback-2026-07-01"
    assert fake.body() == {
        "model": "claude-opus-5-5",
        "max_tokens": 16000,
        "system": "Qualify this lead.",
        "messages": [
            {
                "role": "user",
                "content": [
                    {
                        "type": "image",
                        "source": {
                            "type": "base64",
                            "media_type": "image/jpeg",
                            "data": base64.b64encode(HOME_JPEG).decode(),
                        },
                    },
                    {"type": "text", "text": "Company: Minta Shop"},
                ],
            }
        ],
        "output_config": {"format": {"type": "json_schema", "schema": SCHEMA}},
        "fallbacks": "default",
    }
    assert result == {"values": {"is_serious": True, "profile": "tiles"}}


def test_effort_and_max_tokens_are_configurable_and_fallbacks_can_be_turned_off(tmp_path: Path) -> None:
    fake = FakeClaude(httpx2.Response(200, json=text_answer('{"is_serious": false}')))
    run(fake, ai_job(CONFIG | {"effort": "low", "max_tokens": 2000, "fallbacks": False}), tmp_path)
    body = fake.body()
    assert (body["max_tokens"], body["output_config"]["effort"]) == (2000, "low")
    assert "fallbacks" not in body
    assert "anthropic-beta" not in fake.requests[-1].headers


def test_only_text_blocks_are_read(tmp_path: Path) -> None:
    content = [
        {"type": "thinking", "thinking": "", "signature": "sig"},
        {"type": "text", "text": '{"is_serious": true}'},
    ]
    fake = FakeClaude(httpx2.Response(200, json=message(content)))
    assert run(fake, ai_job(), tmp_path) == {"values": {"is_serious": True}}


def test_a_refusal_fails_without_retry_and_names_its_category(tmp_path: Path) -> None:
    details = {"type": "refusal", "category": "cyber", "explanation": "declined"}
    fake = FakeClaude(httpx2.Response(200, json=message([], "refusal", details)))
    failure = failure_of(fake, ai_job(), tmp_path)
    assert (failure.reason, failure.retry) == ("claude_refused: cyber", False)


@pytest.mark.parametrize("stop", ["max_tokens", "model_context_window_exceeded"])
def test_a_truncated_answer_fails_without_retry(tmp_path: Path, stop: str) -> None:
    fake = FakeClaude(httpx2.Response(200, json=message([{"type": "text", "text": '{"is_ser'}], stop)))
    failure = failure_of(fake, ai_job(), tmp_path)
    assert (failure.reason, failure.retry) == (f"claude_output_truncated: {stop}", False)


def test_only_the_fallback_models_answer_is_read(tmp_path: Path) -> None:
    content = [
        {"type": "text", "text": '{"is_ser'},
        {"type": "fallback", "from": {"model": "claude-opus-5-5"}, "to": {"model": "claude-opus-4-8"}},
        {"type": "text", "text": '{"is_serious": true}'},
    ]
    fake = FakeClaude(httpx2.Response(200, json=message(content)))
    assert run(fake, ai_job(), tmp_path) == {"values": {"is_serious": True}}


def test_the_client_sends_once_to_the_fixed_api_host_without_its_own_retries(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "https://elsewhere.test")
    monkeypatch.setenv("HTTPS_PROXY", "http://proxy.test:3128")
    fake = FakeClaude(httpx2.Response(529, json={"type": "error", "error": {"type": "overloaded_error"}}))
    failure_of(fake, ai_job(), tmp_path)
    assert len(fake.requests) == 1
    assert fake.requests[0].url.host == "api.anthropic.com"


@pytest.mark.parametrize(
    ("text", "reason"),
    [
        ("Sure!", "llm_invalid_output: content is not JSON"),
        ('{"profile": "x"}', "llm_invalid_output: schema required failed at root"),
        ("  ", "llm_invalid_output: empty message content"),
    ],
)
def test_malformed_answers_retry(tmp_path: Path, text: str, reason: str) -> None:
    failure = failure_of(FakeClaude(httpx2.Response(200, json=text_answer(text))), ai_job(), tmp_path)
    assert (failure.reason, failure.retry) == (reason, True)


@pytest.mark.parametrize(
    ("status", "reason", "retry"),
    [
        (429, "claude_unavailable: http 429", True),
        (529, "claude_unavailable: http 529", True),
        (401, "claude_auth_rejected: http 401", False),
        (400, "claude_request_rejected: http 400", False),
    ],
)
def test_http_errors(tmp_path: Path, status: int, reason: str, retry: bool) -> None:
    error = {"type": "error", "error": {"type": "api_error", "message": "no"}}
    failure = failure_of(FakeClaude(httpx2.Response(status, json=error)), ai_job(), tmp_path)
    assert (failure.reason, failure.retry) == (reason, retry)


def test_an_unreachable_api_retries(tmp_path: Path) -> None:
    failure = failure_of(FakeClaude(httpx2.ConnectError("refused")), ai_job(), tmp_path)
    assert (failure.reason, failure.retry) == ("claude_unreachable: APIConnectionError", True)


def test_invalid_config_fails_without_retry(tmp_path: Path) -> None:
    fake = FakeClaude(httpx2.Response(200, json=text_answer("{}")))
    failure = failure_of(fake, ai_job(CONFIG | {"effort": "extreme"}), tmp_path)
    assert failure.retry is False
    assert failure.reason.startswith("invalid_enricher_config: effort")
    assert fake.requests == []


def test_pack_qualifier_config_is_accepted(tmp_path: Path) -> None:
    seed = SEED_SQL.read_text(encoding="utf-8")
    start = seed.index('"provider": "anthropic_claude"')
    block = seed[seed.rindex("$json${", 0, start) + len("$json$") : seed.index("}$json$", start) + 1]
    pack = json.loads(block)
    fake = FakeClaude(httpx2.Response(200, json=text_answer('{"is_serious": true}')))
    config = pack["config"] | {"inputs": ["name"], "user_template": "{{name}}"}
    job = make_job(
        "enrich",
        context={"enricher": enricher("ai_prompt", config, pack["writes"]), "company": {"name": "Minta Shop"}},
        company_id="5d1c0a52-0000-4000-8000-000000000001",
    )
    assert run(fake, job, tmp_path) == {"values": {"is_serious": True}}
    assert fake.body()["model"] == "claude-opus-5-5"
