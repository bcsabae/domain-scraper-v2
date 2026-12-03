from __future__ import annotations

import base64
import hashlib
import hmac
import json
import socket

import pytest

from outreach_worker.handlers import JobFailure
from outreach_worker.kinds.webhook import WebhookHandler, signature
from tests.kind_fakes import (
    HOOK_HOST,
    HookResponse,
    ReceivedHook,
    handler_control,
    running_hook_server,
    self_signed_certificate,
)
from tests.support import ALLOW_LOCAL, PUBLIC_ANY_PORT, PUBLIC_IP, fixed
from tests.worker_fakes import FakeApi, make_job

SECRET_REF = "ws:webhook:n8n"
RAW_SECRET = "plain-signing-secret"
STANDARD_KEY = b"standard-webhooks-key-bytes"
STANDARD_SECRET = "whsec_" + base64.b64encode(STANDARD_KEY).decode()
NOW = 1_764_700_000
PAYLOAD = {"webhook_id": "w-1", "event": "manual", "subject": {"type": "company", "id": "c-1", "name": "Árvíztűrő"}}


@pytest.fixture(scope="module")
def certificate(tmp_path_factory):
    return self_signed_certificate(tmp_path_factory.mktemp("tls"), HOOK_HOST)


@pytest.fixture
def received() -> list[ReceivedHook]:
    return []


@pytest.fixture
def responses() -> dict[str, HookResponse]:
    return {}


@pytest.fixture
def hook_port(certificate, responses, received, fake_dns):
    fake_dns({HOOK_HOST: fixed(PUBLIC_IP)})
    with running_hook_server(certificate, responses, received) as port:
        yield port


@pytest.fixture
def handler(certificate) -> WebhookHandler:
    return WebhookHandler(PUBLIC_ANY_PORT, certificate.client_context(), 1, lambda: NOW)


@pytest.fixture
def api() -> FakeApi:
    return FakeApi(secrets={SECRET_REF: RAW_SECRET})


def webhook_job(url: str, secret_ref: str | None = SECRET_REF, payload: dict = PAYLOAD):
    context = {"webhook": {"id": "w-1", "url": url, "secret_ref": secret_ref, "options": {}}}
    return make_job("webhook", payload=payload, context=context)


def hook_url(port: int, path: str = "/in") -> str:
    return f"https://{HOOK_HOST}:{port}{path}"


def expected_signature(key: bytes, hook: ReceivedHook) -> str:
    signed = f"{hook.headers['webhook-id']}.{hook.headers['webhook-timestamp']}.".encode() + hook.body
    return "v1," + base64.b64encode(hmac.new(key, signed, hashlib.sha256).digest()).decode()


def deliver(handler, api, job, tmp_path):
    return handler(job, handler_control(api, tmp_path))


def test_a_delivery_posts_the_payload_as_signed_json(handler, api, hook_port, received, tmp_path):
    job = webhook_job(hook_url(hook_port))
    assert deliver(handler, api, job, tmp_path) == {"status": 200}
    [hook] = received
    assert hook.path == "/in"
    assert hook.json() == PAYLOAD
    assert hook.headers["content-type"] == "application/json"
    assert hook.headers["webhook-id"] == str(job.id)
    assert hook.headers["webhook-timestamp"] == str(NOW)
    assert hook.headers["webhook-signature"] == expected_signature(RAW_SECRET.encode(), hook)
    assert api.args_of("read_secret") == [(SECRET_REF,)]


def test_a_standard_webhooks_secret_signs_with_its_decoded_key(handler, hook_port, received, tmp_path):
    api = FakeApi(secrets={SECRET_REF: STANDARD_SECRET})
    deliver(handler, api, webhook_job(hook_url(hook_port)), tmp_path)
    [hook] = received
    assert hook.headers["webhook-signature"] == expected_signature(STANDARD_KEY, hook)


def test_the_secret_itself_is_never_sent(handler, api, hook_port, received, tmp_path):
    deliver(handler, api, webhook_job(hook_url(hook_port)), tmp_path)
    [hook] = received
    sent = json.dumps(hook.headers) + hook.body.decode()
    assert RAW_SECRET not in sent
    assert SECRET_REF not in sent


def test_a_webhook_without_a_secret_is_sent_unsigned(handler, api, hook_port, received, tmp_path):
    assert deliver(handler, api, webhook_job(hook_url(hook_port), secret_ref=None), tmp_path) == {"status": 200}
    [hook] = received
    assert "webhook-signature" not in hook.headers
    assert api.named("read_secret") == []


@pytest.mark.parametrize("status", [201, 202, 204])
def test_any_2xx_is_a_success(handler, api, hook_port, responses, tmp_path, status):
    responses["/in"] = HookResponse(status=status)
    assert deliver(handler, api, webhook_job(hook_url(hook_port)), tmp_path) == {"status": status}


@pytest.mark.parametrize("status", [301, 302, 307, 308])
def test_a_redirect_is_never_followed_and_not_retried(handler, api, hook_port, responses, received, tmp_path, status):
    responses["/in"] = HookResponse(status=status, location=hook_url(hook_port, "/elsewhere"))
    with pytest.raises(JobFailure) as failure:
        deliver(handler, api, webhook_job(hook_url(hook_port)), tmp_path)
    assert (failure.value.reason, failure.value.retry) == (f"webhook_redirect_not_followed: {status}", False)
    assert [hook.path for hook in received] == ["/in"]


@pytest.mark.parametrize(
    ("status", "reason", "retry"),
    [
        (400, "request_rejected", False),
        (401, "auth_rejected", False),
        (404, "request_rejected", False),
        (410, "request_rejected", False),
        (408, "unavailable", True),
        (429, "unavailable", True),
        (500, "unavailable", True),
        (503, "unavailable", True),
    ],
)
def test_error_statuses_retry_only_when_transient(handler, api, hook_port, responses, tmp_path, status, reason, retry):
    responses["/in"] = HookResponse(status=status)
    with pytest.raises(JobFailure) as failure:
        deliver(handler, api, webhook_job(hook_url(hook_port)), tmp_path)
    assert (failure.value.reason, failure.value.retry) == (f"webhook_{reason}: http {status}", retry)


def test_a_slow_endpoint_times_out_and_retries(handler, api, hook_port, responses, tmp_path):
    responses["/in"] = HookResponse(delay_seconds=3)
    with pytest.raises(JobFailure) as failure:
        deliver(handler, api, webhook_job(hook_url(hook_port)), tmp_path)
    assert (failure.value.reason, failure.value.retry) == ("webhook_unreachable: ReadTimeout", True)


def free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


def test_an_unreachable_endpoint_retries(handler, api, fake_dns, tmp_path):
    fake_dns({HOOK_HOST: fixed(PUBLIC_IP)})
    with pytest.raises(JobFailure) as failure:
        deliver(handler, api, webhook_job(hook_url(free_port())), tmp_path)
    assert (failure.value.reason, failure.value.retry) == ("webhook_unreachable: ProxyError", True)


def test_a_tls_failure_retries(api, hook_port, received, tmp_path):
    with pytest.raises(JobFailure) as failure:
        deliver(WebhookHandler(PUBLIC_ANY_PORT, timeout_seconds=1), api, webhook_job(hook_url(hook_port)), tmp_path)
    assert (failure.value.reason, failure.value.retry) == ("webhook_unreachable: ConnectError", True)
    assert received == []


@pytest.mark.parametrize("answer", ["127.0.0.1", "10.0.0.7", "169.254.169.254"])
def test_a_private_address_after_dns_is_blocked_without_retry(
    handler, api, hook_port, received, fake_dns, tmp_path, answer
):
    fake_dns({HOOK_HOST: fixed(answer)})
    with pytest.raises(JobFailure) as failure:
        deliver(handler, api, webhook_job(hook_url(hook_port)), tmp_path)
    assert (failure.value.reason, failure.value.retry) == (f"webhook_blocked_address: {HOOK_HOST}", False)
    assert received == []


def test_a_private_ip_literal_is_blocked_without_retry(handler, api, hook_port, received, tmp_path):
    with pytest.raises(JobFailure) as failure:
        deliver(handler, api, webhook_job(f"https://127.0.0.1:{hook_port}/in"), tmp_path)
    assert (failure.value.reason, failure.value.retry) == ("webhook_blocked_address: 127.0.0.1", False)
    assert received == []


def test_only_an_explicit_allow_private_policy_reaches_a_local_endpoint(
    certificate, api, hook_port, received, fake_dns, tmp_path
):
    fake_dns({HOOK_HOST: fixed("127.0.0.1")})
    handler = WebhookHandler(ALLOW_LOCAL, certificate.client_context(), 1, lambda: NOW)
    assert deliver(handler, api, webhook_job(hook_url(hook_port)), tmp_path) == {"status": 200}
    assert len(received) == 1


@pytest.mark.parametrize("url", ["http://hooks.example.com/in", "ftp://hooks.example.com/in", "https:///in"])
def test_a_non_https_url_fails_without_retry_or_request(handler, api, hook_port, received, tmp_path, url):
    with pytest.raises(JobFailure) as failure:
        deliver(handler, api, webhook_job(url), tmp_path)
    assert (failure.value.reason, failure.value.retry) == ("webhook_url_not_https", False)
    assert received == []


def test_a_missing_webhook_fails_without_retry(handler, api, tmp_path):
    job = make_job("webhook", payload=PAYLOAD, context={"webhook": None})
    with pytest.raises(JobFailure) as failure:
        deliver(handler, api, job, tmp_path)
    assert (failure.value.reason, failure.value.retry) == ("webhook_not_found", False)


def test_an_unavailable_secret_fails_without_retry_or_request(handler, hook_port, received, tmp_path):
    with pytest.raises(JobFailure) as failure:
        deliver(handler, FakeApi(), webhook_job(hook_url(hook_port)), tmp_path)
    assert (failure.value.reason, failure.value.retry) == ("secret_unavailable: webhook", False)
    assert received == []


def test_an_invalid_standard_secret_fails_without_retry(handler, hook_port, received, tmp_path):
    api = FakeApi(secrets={SECRET_REF: "whsec_not base64!"})
    with pytest.raises(JobFailure) as failure:
        deliver(handler, api, webhook_job(hook_url(hook_port)), tmp_path)
    assert (failure.value.reason, failure.value.retry) == ("webhook_secret_invalid", False)
    assert received == []


def test_signature_matches_the_standard_webhooks_test_vector():
    body = b'{"test": 2432232314}'
    secret = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw"
    expected = "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE="
    assert signature(secret, "msg_p5jXN8AQM9LWM0D4loKWxJek", 1614265330, body) == expected


def test_the_default_policy_only_reaches_https_ports(api, hook_port, received, certificate, tmp_path):
    handler = WebhookHandler(tls=certificate.client_context(), timeout_seconds=1, clock=lambda: NOW)
    with pytest.raises(JobFailure) as failure:
        deliver(handler, api, webhook_job(hook_url(hook_port)), tmp_path)
    assert (failure.value.reason, failure.value.retry) == (f"webhook_blocked_port: {hook_port}", False)
    assert received == []
