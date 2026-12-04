from __future__ import annotations

import base64
import json
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest
import respx

from crawl_engine import CrawlResult, write_pages
from crawl_engine.models import Page
from outreach_worker.environment import SettingsError
from outreach_worker.handlers import JobFailure
from outreach_worker.kinds.enrich import enrich_handler
from tests.kind_fakes import handler_control
from tests.pack import SEED_SQL
from tests.provider_fakes import PROVIDER_ENVIRONMENT, enricher, provider_setup
from tests.worker_fakes import FakeApi, make_job

COMPLETIONS_URL = f"{PROVIDER_ENVIRONMENT['LLM_BASE_URL']}/chat/completions"
RAW_PATH = "ws/crawl-job/pages.jsonl.gz"
PAGE_URLS = ["https://shop.example/", "https://shop.example/termekek/csempe", "https://shop.example/kosar"]
PAGE_CONTENT = {"home": ["Csempe és burkolat webáruház"], "imprint": ["Minta Kft. 1234 Budapest"]}
WRITES = ["is_serious", "has_webshop", "profile"]
SYSTEM_PROMPT = "Qualify this lead."
SCHEMA = {
    "type": "object",
    "properties": {
        "is_serious": {"type": "boolean"},
        "has_webshop": {"type": "boolean"},
        "profile": {"type": "string"},
    },
    "required": ["is_serious"],
}
CONFIG = {
    "provider": "openai_compatible_llm",
    "model": "claude-4-6-sonnet",
    "inputs": ["all_urls", "page_content"],
    "system_prompt": SYSTEM_PROMPT,
    "user_template": "all urls: [{{all_urls}}] other content: [{{page_content}}]",
    "response_schema": SCHEMA,
}


def completion(content: str) -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "id": "chatcmpl-1",
            "object": "chat.completion",
            "model": "claude-4-6-sonnet",
            "choices": [{"index": 0, "message": {"role": "assistant", "content": content}, "finish_reason": "stop"}],
            "usage": {"prompt_tokens": 812, "completion_tokens": 21, "total_tokens": 833},
        },
    )


@pytest.fixture
def stored_pages(tmp_path: Path) -> bytes:
    fetched_at = datetime(2026, 12, 3, tzinfo=UTC)
    pages = [Page(url, 0, "home", "<html></html>", "", [], [], fetched_at) for url in PAGE_URLS]
    path = tmp_path / "source.gz"
    write_pages(CrawlResult(pages=pages), path)
    return path.read_bytes()


HOME_SHOT = "ws/crawl-job/home.jpg"
HOME_JPEG = b"\xff\xd8\xff\xe0home"


def crawl_run(extracts: dict | None = None, screenshots: list | None = None) -> dict:
    return {
        "id": "run-1",
        "raw_path": RAW_PATH,
        "extracts": {"page_content": PAGE_CONTENT} if extracts is None else extracts,
        "finished_at": "2026-12-03T10:00:00+00:00",
        "screenshots": screenshots or [],
    }


def ai_job(config=CONFIG, writes=WRITES, run="default", company=None):
    context = {
        "enricher": enricher("ai_prompt", config, writes),
        "company": company or {"name": "Minta Shop", "country": "HU"},
        "crawl_run": crawl_run() if run == "default" else run,
    }
    return make_job("enrich", context=context, company_id="5d1c0a52-0000-4000-8000-000000000001")


def run(job, tmp_path: Path, stored_pages: bytes = b"", objects: dict | None = None) -> dict:
    api = FakeApi(objects={RAW_PATH: stored_pages} | (objects or {}))
    return enrich_handler(provider_setup())(job, handler_control(api, tmp_path / "work"))


def failure_of(job, tmp_path: Path, stored_pages: bytes = b"") -> JobFailure:
    with pytest.raises(JobFailure) as raised:
        run(job, tmp_path, stored_pages)
    return raised.value


@respx.mock
def test_sends_the_n8n_payload_and_returns_writable_values(tmp_path: Path, stored_pages: bytes) -> None:
    route = respx.post(COMPLETIONS_URL).mock(
        return_value=completion('{"is_serious": true, "has_webshop": true, "profile": "tile webshop", "extra": 1}')
    )
    result = run(ai_job(), tmp_path, stored_pages)
    request = route.calls.last.request
    assert request.headers["Authorization"] == f"Bearer {PROVIDER_ENVIRONMENT['LLM_API_KEY']}"
    content = json.dumps(PAGE_CONTENT, ensure_ascii=False, separators=(",", ":"))
    assert json.loads(request.content) == {
        "model": "claude-4-6-sonnet",
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": f"all urls: [{','.join(PAGE_URLS)}] other content: [{content}]"},
        ],
        "response_format": {"type": "json_schema", "json_schema": {"name": "response", "schema": SCHEMA}},
    }
    assert result == {"values": {"is_serious": True, "has_webshop": True, "profile": "tile webshop"}}


@respx.mock
def test_empty_answers_and_unwritable_keys_are_left_out(tmp_path: Path, stored_pages: bytes) -> None:
    respx.post(COMPLETIONS_URL).mock(return_value=completion('{"is_serious": false, "profile": "  "}'))
    assert run(ai_job(writes=["is_serious"]), tmp_path, stored_pages) == {"values": {"is_serious": False}}


def test_pack_prompt_config_is_accepted(tmp_path: Path, stored_pages: bytes) -> None:
    seed = SEED_SQL.read_text(encoding="utf-8")
    start = seed.index('"provider": "openai_compatible_llm"')
    block = seed[seed.rindex("$json${", 0, start) + len("$json$") : seed.index("}$json$", start) + 1]
    pack = json.loads(block)
    with respx.mock:
        respx.post(COMPLETIONS_URL).mock(return_value=completion('{"is_serious": true}'))
        result = run(ai_job(config=pack["config"], writes=pack["writes"]), tmp_path, stored_pages)
    assert result == {"values": {"is_serious": True}}


@respx.mock
def test_company_fields_fill_inputs_without_a_crawl(tmp_path: Path) -> None:
    config = CONFIG | {"inputs": ["name", "country"], "user_template": "{{ name }} ({{country}})"}
    route = respx.post(COMPLETIONS_URL).mock(return_value=completion('{"is_serious": true}'))
    run(ai_job(config=config, run=None), tmp_path)
    assert json.loads(route.calls.last.request.content)["messages"][1]["content"] == "Minta Shop (HU)"


@respx.mock
def test_missing_extract_of_an_existing_crawl_is_empty(tmp_path: Path, stored_pages: bytes) -> None:
    route = respx.post(COMPLETIONS_URL).mock(return_value=completion('{"is_serious": true}'))
    run(ai_job(run=crawl_run(extracts={})), tmp_path, stored_pages)
    user = json.loads(route.calls.last.request.content)["messages"][1]["content"]
    assert user == f"all urls: [{','.join(PAGE_URLS)}] other content: []"


@pytest.mark.parametrize("inputs", [["all_urls"], ["page_content"]])
def test_inputs_needing_a_crawl_fail_without_one(tmp_path: Path, inputs: list[str]) -> None:
    config = CONFIG | {"inputs": inputs, "user_template": "{{" + inputs[0] + "}}"}
    failure = failure_of(ai_job(config=config, run=None), tmp_path)
    assert (failure.reason, failure.retry) == (f"crawl_run_required: {inputs[0]}", False)


def test_missing_raw_file_fails_without_retry(tmp_path: Path) -> None:
    api = FakeApi()
    with pytest.raises(JobFailure) as raised:
        enrich_handler(provider_setup())(ai_job(), handler_control(api, tmp_path))
    assert (raised.value.reason, raised.value.retry) == (f"raw_file_not_found: {RAW_PATH}", False)


def test_placeholder_without_input_fails(tmp_path: Path, stored_pages: bytes) -> None:
    config = CONFIG | {"user_template": "{{all_urls}} {{brand_name}}"}
    failure = failure_of(ai_job(config=config), tmp_path, stored_pages)
    assert (failure.reason, failure.retry) == ("prompt_input_missing: brand_name", False)


@pytest.mark.parametrize(
    ("content", "reason"),
    [
        ("Sure! Here it is.", "llm_invalid_output: content is not JSON"),
        ("[true]", "llm_invalid_output: content is not a JSON object"),
        ('{"has_webshop": true}', "llm_invalid_output: schema required failed at root"),
        ('{"is_serious": "yes"}', "llm_invalid_output: schema type failed at is_serious"),
        ("", "llm_invalid_output: empty message content"),
    ],
)
@respx.mock
def test_malformed_output_retries(tmp_path: Path, stored_pages: bytes, content: str, reason: str) -> None:
    respx.post(COMPLETIONS_URL).mock(return_value=completion(content))
    failure = failure_of(ai_job(), tmp_path, stored_pages)
    assert (failure.reason, failure.retry) == (reason, True)


@respx.mock
def test_answer_without_choices_retries(tmp_path: Path, stored_pages: bytes) -> None:
    respx.post(COMPLETIONS_URL).mock(return_value=httpx.Response(200, json={"choices": []}))
    failure = failure_of(ai_job(), tmp_path, stored_pages)
    assert (failure.reason, failure.retry) == ("llm_invalid_output: no message content", True)


@pytest.mark.parametrize(
    ("status", "reason", "retry"),
    [
        (429, "llm_unavailable: http 429", True),
        (503, "llm_unavailable: http 503", True),
        (401, "llm_auth_rejected: http 401", False),
        (400, "llm_request_rejected: http 400", False),
    ],
)
@respx.mock
def test_http_errors(tmp_path: Path, stored_pages: bytes, status: int, reason: str, retry: bool) -> None:
    respx.post(COMPLETIONS_URL).mock(return_value=httpx.Response(status, json={"error": {"message": "no"}}))
    failure = failure_of(ai_job(), tmp_path, stored_pages)
    assert (failure.reason, failure.retry) == (reason, retry)


def test_invalid_response_schema_fails_without_retry(tmp_path: Path, stored_pages: bytes) -> None:
    failure = failure_of(ai_job(config=CONFIG | {"response_schema": {"type": 12}}), tmp_path, stored_pages)
    assert (failure.reason, failure.retry) == ("invalid_enricher_config: response_schema", False)
    failure = failure_of(ai_job(config={"provider": "openai_compatible_llm"}), tmp_path, stored_pages)
    assert failure.reason == (
        "invalid_enricher_config: model: Field required; system_prompt: Field required; "
        "user_template: Field required; response_schema: Field required"
    )


def test_enrich_factory_needs_some_provider_and_complete_llm_settings() -> None:
    with pytest.raises(SettingsError, match="providers: LLM_API_KEY, LLM_BASE_URL, SERPAPI_KEY"):
        enrich_handler(provider_setup(LLM_BASE_URL="", LLM_API_KEY="", SERPAPI_KEY=""))
    with pytest.raises(SettingsError, match="LLM_API_KEY"):
        enrich_handler(provider_setup(LLM_API_KEY=""))


def test_provider_without_settings_fails_its_jobs(tmp_path: Path) -> None:
    handler = enrich_handler(provider_setup(LLM_BASE_URL="", LLM_API_KEY=""))
    with pytest.raises(JobFailure) as raised:
        handler(ai_job(), handler_control(FakeApi(), tmp_path))
    assert (raised.value.reason, raised.value.retry) == ("provider_not_configured: openai_compatible_llm", False)


SHOTS = [{"url": "https://shop.example/", "kind": "home", "path": HOME_SHOT, "w": 1280, "h": 800}]
IMAGE_CONFIG = CONFIG | {
    "inputs": ["name"],
    "user_template": "Judge {{name}} from its homepage.",
    "images": ["home", "product"],
}


@respx.mock
def test_screenshots_are_sent_as_images_after_the_text(tmp_path: Path) -> None:
    route = respx.post(COMPLETIONS_URL).mock(return_value=completion('{"is_serious": true}'))
    run(ai_job(config=IMAGE_CONFIG, run=crawl_run(screenshots=SHOTS)), tmp_path, objects={HOME_SHOT: HOME_JPEG})
    user = json.loads(route.calls.last.request.content)["messages"][1]["content"]
    assert user == [
        {"type": "text", "text": "Judge Minta Shop from its homepage."},
        {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + base64.b64encode(HOME_JPEG).decode()}},
    ]


@respx.mock
def test_a_crawl_without_the_screenshot_sends_text_only(tmp_path: Path) -> None:
    route = respx.post(COMPLETIONS_URL).mock(return_value=completion('{"is_serious": true}'))
    run(ai_job(config=IMAGE_CONFIG, run=crawl_run()), tmp_path)
    assert (
        json.loads(route.calls.last.request.content)["messages"][1]["content"] == "Judge Minta Shop from its homepage."
    )


def test_images_need_a_crawl(tmp_path: Path) -> None:
    failure = failure_of(ai_job(config=IMAGE_CONFIG, run=None), tmp_path)
    assert (failure.reason, failure.retry) == ("crawl_run_required: images", False)


def test_a_listed_screenshot_missing_from_storage_fails_without_retry(tmp_path: Path) -> None:
    failure = failure_of(ai_job(config=IMAGE_CONFIG, run=crawl_run(screenshots=SHOTS)), tmp_path)
    assert (failure.reason, failure.retry) == (f"screenshot_not_found: {HOME_SHOT}", False)
