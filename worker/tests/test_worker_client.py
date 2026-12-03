from __future__ import annotations

import json
import logging
import threading
import time
from datetime import UTC, datetime
from uuid import UUID, uuid4

import httpx
import pytest
import respx

from outreach_worker.auth import AuthSession
from outreach_worker.client import ApiClient
from outreach_worker.errors import (
    ApiUnavailable,
    Conflict,
    ContractViolation,
    Forbidden,
    Invalid,
    LeaseLost,
    LoginRejected,
    NotFound,
    Rejected,
)
from outreach_worker.ports import Claimed
from outreach_worker.redaction import Redactor

BASE = "http://supabase.test"
KEY = "sb_publishable_key"
WORKSPACE = UUID("8d1f8c1e-0000-4000-8000-000000000001")
PASSWORD = "worker-password-123"
TOKEN_URL = f"{BASE}/auth/v1/token"
RPC = f"{BASE}/rest/v1/rpc"


class Clock:
    def __init__(self) -> None:
        self.now = 1_000_000.0

    def __call__(self) -> float:
        return self.now


def token_response(access: str, refresh: str, clock: Clock, lifetime: int = 3600) -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "access_token": access,
            "refresh_token": refresh,
            "expires_in": lifetime,
            "expires_at": int(clock.now + lifetime),
            "token_type": "bearer",
        },
    )


def grant_of(request: httpx.Request) -> str:
    return request.url.params["grant_type"]


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def redactor() -> Redactor:
    return Redactor()


@pytest.fixture
def api(clock, redactor):
    http = httpx.Client()
    auth = AuthSession(http, BASE, KEY, "worker@example.test", PASSWORD, redactor, clock)
    client = ApiClient(BASE, KEY, WORKSPACE, auth, http, redactor)
    yield client
    client.close()


@pytest.fixture
def mock(clock):
    with respx.mock(assert_all_called=False) as router:
        tokens = iter(range(1, 100))

        def issue(request: httpx.Request) -> httpx.Response:
            number = next(tokens)
            return token_response(f"access-{number}", f"refresh-{number}", clock)

        router.post(TOKEN_URL).mock(side_effect=issue)
        yield router


def test_rpc_sends_the_api_headers_and_arguments(api, mock):
    route = mock.post(f"{RPC}/claim_jobs").mock(return_value=httpx.Response(200, json=[]))
    assert api.claim_jobs(["crawl"], 2, "box-1", 300) == Claimed()
    request = route.calls.last.request
    assert request.headers["apikey"] == KEY
    assert request.headers["authorization"] == "Bearer access-1"
    assert request.headers["content-profile"] == "api_v1"
    assert request.headers["accept-profile"] == "api_v1"
    assert request.headers["x-workspace-id"] == str(WORKSPACE)
    assert json.loads(request.content) == {"p_kinds": ["crawl"], "p_n": 2, "p_worker": "box-1", "p_lease_seconds": 300}


def test_login_uses_the_password_grant_with_the_publishable_key(api, mock):
    api.login()
    request = mock.calls.last.request
    assert grant_of(request) == "password"
    assert request.headers["apikey"] == KEY
    assert json.loads(request.content) == {"email": "worker@example.test", "password": PASSWORD}
    assert api.logged_in


def test_a_rejected_login_is_typed(api):
    with respx.mock() as router:
        router.post(TOKEN_URL).mock(
            return_value=httpx.Response(400, json={"error_code": "invalid_credentials", "msg": "Invalid login"})
        )
        with pytest.raises(LoginRejected) as error:
            api.login()
    assert error.value.code == "invalid_credentials"
    assert not api.logged_in


def test_the_token_is_reused_and_refreshed_before_expiry(api, mock, clock):
    mock.post(f"{RPC}/read_secret").mock(return_value=httpx.Response(200, json="value"))
    api.read_secret("ref")
    api.read_secret("ref")
    assert [grant_of(call.request) for call in mock.calls if call.request.url.path == "/auth/v1/token"] == ["password"]
    clock.now += 3600 - 30
    api.read_secret("ref")
    token_calls = [call.request for call in mock.calls if call.request.url.path == "/auth/v1/token"]
    assert grant_of(token_calls[-1]) == "refresh_token"
    assert json.loads(token_calls[-1].content) == {"refresh_token": "refresh-1"}
    assert mock.calls.last.request.headers["authorization"] == "Bearer access-2"


def test_a_rejected_refresh_falls_back_to_the_password(api, clock):
    with respx.mock() as router:
        responses = iter(
            [
                token_response("access-1", "refresh-1", clock),
                httpx.Response(400, json={"error_code": "refresh_token_already_used"}),
                token_response("access-2", "refresh-2", clock),
            ]
        )
        token = router.post(TOKEN_URL).mock(side_effect=lambda request: next(responses))
        router.post(f"{RPC}/read_secret").mock(return_value=httpx.Response(200, json="value"))
        api.read_secret("ref")
        clock.now += 3600
        api.read_secret("ref")
    assert [grant_of(call.request) for call in token.calls] == ["password", "refresh_token", "password"]


def test_a_401_refreshes_once_and_retries(api, mock):
    route = mock.post(f"{RPC}/read_secret").mock(
        side_effect=[
            httpx.Response(401, json={"code": "PGRST303", "message": "JWT expired"}),
            httpx.Response(200, json="v"),
        ]
    )
    assert api.read_secret("ref") == "v"
    assert [call.request.headers["authorization"] for call in route.calls] == ["Bearer access-1", "Bearer access-2"]


def test_a_second_401_is_forbidden(api, mock):
    mock.post(f"{RPC}/read_secret").mock(return_value=httpx.Response(401, json={"code": "PGRST301", "message": "bad"}))
    with pytest.raises(Forbidden):
        api.read_secret("ref")


def postgrest(status: int, sqlstate: str, message: str, details: str = "") -> httpx.Response:
    return httpx.Response(status, json={"code": sqlstate, "message": message, "details": details, "hint": None})


@pytest.mark.parametrize(
    ("response", "error_type", "code", "detail"),
    [
        (postgrest(403, "42501", "lease_lost"), LeaseLost, "lease_lost", ""),
        (postgrest(403, "42501", "secret_not_available"), Forbidden, "secret_not_available", ""),
        (postgrest(404, "P0002", "company_not_found"), NotFound, "company_not_found", ""),
        (postgrest(400, "22023", "invalid_claim", "n"), Invalid, "invalid_claim", "n"),
        (
            postgrest(404, "PGRST202", "Could not find the function"),
            Rejected,
            "PGRST202",
            "Could not find the function",
        ),
        (postgrest(409, "23505", "duplicate key"), Rejected, "23505", "duplicate key"),
        (httpx.Response(400, text="not json"), Rejected, "http_400", ""),
        (httpx.Response(503, text="down"), ApiUnavailable, "http_503", ""),
        (httpx.Response(429, text="slow down"), ApiUnavailable, "http_429", ""),
        (postgrest(500, "P0002", "company_not_found"), NotFound, "company_not_found", ""),
        (postgrest(500, "P0001", "boom"), ApiUnavailable, "http_500", ""),
        (postgrest(400, "22023", "invalid_claim"), Invalid, "invalid_claim", ""),
        (postgrest(400, "22023", "invalid_lease", "4000"), Invalid, "invalid_lease", "4000"),
        (postgrest(409, "55000", "send_in_progress"), Conflict, "send_in_progress", ""),
        (postgrest(500, "55P03", "lock_not_available"), Conflict, "lock_not_available", ""),
    ],
)
def test_postgrest_errors_are_typed(api, mock, response, error_type, code, detail):
    mock.post(f"{RPC}/claim_jobs").mock(return_value=response)
    with pytest.raises(error_type) as error:
        api.claim_jobs(["crawl"], 1, "box-1", 300)
    assert type(error.value) is error_type
    assert (error.value.code, error.value.detail) == (code, detail)


def test_network_failures_are_transient(api, mock):
    mock.post(f"{RPC}/claim_jobs").mock(side_effect=httpx.ConnectError("refused"))
    with pytest.raises(ApiUnavailable, match="network_error"):
        api.claim_jobs(["crawl"], 1, "box-1", 300)


def test_an_unreachable_auth_server_is_transient(api):
    with respx.mock() as router:
        router.post(TOKEN_URL).mock(side_effect=httpx.ConnectTimeout("slow"))
        with pytest.raises(ApiUnavailable):
            api.login()


@pytest.mark.parametrize(
    ("response", "code"),
    [
        (postgrest(400, "22023", "job_not_running", "queued"), "job_not_running"),
        (postgrest(404, "P0002", "job_not_found"), "job_not_found"),
        (postgrest(403, "42501", "lease_lost"), "lease_lost"),
    ],
)
@pytest.mark.parametrize("call", ["renew_job", "complete_job", "fail_job", "release_job"])
def test_a_job_that_is_no_longer_held_is_a_lost_lease(api, mock, response, code, call):
    mock.post(f"{RPC}/{call}").mock(return_value=response)
    calls = {
        "renew_job": lambda: api.renew_job(uuid4(), "box-1", 300),
        "complete_job": lambda: api.complete_job(uuid4(), "box-1", {}),
        "fail_job": lambda: api.fail_job(uuid4(), "box-1", "boom", True),
        "release_job": lambda: api.release_job(uuid4(), "box-1", 5),
    }
    with pytest.raises(LeaseLost) as error:
        calls[call]()
    assert error.value.code == code


def test_other_job_call_errors_keep_their_type(api, mock):
    mock.post(f"{RPC}/fail_job").mock(return_value=postgrest(400, "22023", "error_required"))
    with pytest.raises(Invalid, match="error_required"):
        api.fail_job(uuid4(), "box-1", " ", True)


def test_claim_jobs_parses_jobs_and_ignores_added_keys(api, mock):
    job_id, company_id = uuid4(), uuid4()
    row = {
        "id": str(job_id),
        "kind": "crawl",
        "payload": {"url": "https://shop.example"},
        "attempts": 1,
        "max_attempts": 5,
        "company_id": str(company_id),
        "locked_until": "2026-12-03T10:00:00+00:00",
        "context": {"signals": []},
        "added_later": True,
    }
    mock.post(f"{RPC}/claim_jobs").mock(return_value=httpx.Response(200, json=[row]))
    [job] = api.claim_jobs(["crawl"], 1, "box-1", 300).jobs
    assert job.id == job_id
    assert job.company_id == company_id
    assert job.locked_until == datetime(2026, 12, 3, 10, tzinfo=UTC)
    assert job.payload == {"url": "https://shop.example"}


def test_renew_complete_and_fail_send_the_worker_and_job(api, mock):
    job_id = uuid4()
    renew = mock.post(f"{RPC}/renew_job").mock(return_value=httpx.Response(200, json="2026-12-03T10:05:00+00:00"))
    complete = mock.post(f"{RPC}/complete_job").mock(return_value=httpx.Response(204))
    fail = mock.post(f"{RPC}/fail_job").mock(return_value=httpx.Response(200, json="queued"))
    release = mock.post(f"{RPC}/release_job").mock(return_value=httpx.Response(200, json="queued"))
    assert api.renew_job(job_id, "box-1", 60, timeout=2.5) == datetime(2026, 12, 3, 10, 5, tzinfo=UTC)
    assert all(2 < value <= 2.5 for value in renew.calls.last.request.extensions["timeout"].values())
    assert api.release_job(job_id, "box-1", 5) == "queued"
    assert json.loads(release.calls.last.request.content) == {"p_job_id": str(job_id), "p_worker": "box-1"}
    assert api.complete_job(job_id, "box-1", {"pages": 3}) is None
    assert api.fail_job(job_id, "box-1", "boom", False) == "queued"
    assert json.loads(renew.calls.last.request.content) == {
        "p_job_id": str(job_id),
        "p_worker": "box-1",
        "p_lease_seconds": 60,
    }
    assert json.loads(complete.calls.last.request.content) == {
        "p_job_id": str(job_id),
        "p_worker": "box-1",
        "p_result": {"pages": 3},
    }
    assert json.loads(fail.calls.last.request.content) == {
        "p_job_id": str(job_id),
        "p_worker": "box-1",
        "p_error": "boom",
        "p_retry": False,
    }


def test_read_secret_values_are_redacted_afterwards(api, mock):
    mock.post(f"{RPC}/read_secret").mock(return_value=httpx.Response(200, json="mailbox-token-xyz"))
    assert api.read_secret("ws:mailbox:1") == "mailbox-token-xyz"
    assert api.redact("failed with mailbox-token-xyz and access-1") == "failed with *** and ***"
    assert api.redact(f"password {PASSWORD}") == "password ***"


def test_a_missing_secret_is_not_found(api, mock):
    mock.post(f"{RPC}/read_secret").mock(return_value=httpx.Response(200, json=None))
    with pytest.raises(NotFound, match="secret_not_found"):
        api.read_secret("ws:mailbox:1")


def test_upload_upserts_into_the_crawls_bucket(api, mock, tmp_path):
    path = tmp_path / "pages.jsonl.gz"
    path.write_bytes(b"gzip-bytes")
    route = mock.post(f"{BASE}/storage/v1/object/crawls/ws/job/pages.jsonl.gz").mock(
        return_value=httpx.Response(200, json={"Key": "crawls/ws/job/pages.jsonl.gz"})
    )
    api.upload("crawls", "ws/job/pages.jsonl.gz", path, "application/gzip")
    request = route.calls.last.request
    assert request.content == b"gzip-bytes"
    assert request.headers["content-type"] == "application/gzip"
    assert request.headers["x-upsert"] == "true"
    assert request.headers["authorization"] == "Bearer access-1"
    assert request.headers["apikey"] == KEY


def test_download_reads_an_object(api, mock):
    mock.get(f"{BASE}/storage/v1/object/authenticated/crawls/ws/job/home.jpg").mock(
        return_value=httpx.Response(200, content=b"jpeg")
    )
    assert api.download("crawls", "ws/job/home.jpg") == b"jpeg"


@pytest.mark.parametrize(
    ("response", "error_type", "code"),
    [
        (
            httpx.Response(400, json={"statusCode": "403", "error": "Unauthorized", "message": "rls"}),
            Forbidden,
            "storage_forbidden",
        ),
        (
            httpx.Response(403, json={"statusCode": "403", "error": "Unauthorized", "message": "rls"}),
            Forbidden,
            "storage_forbidden",
        ),
        (
            httpx.Response(400, json={"statusCode": "404", "error": "not_found", "message": "Object not found"}),
            NotFound,
            "object_not_found",
        ),
        (
            httpx.Response(400, json={"statusCode": "415", "error": "invalid_mime_type", "message": "mime"}),
            Rejected,
            "storage_rejected",
        ),
        (httpx.Response(502, text="bad gateway"), ApiUnavailable, "http_502"),
    ],
)
def test_storage_errors_are_typed(api, mock, response, error_type, code):
    mock.get(f"{BASE}/storage/v1/object/authenticated/crawls/ws/job/home.jpg").mock(return_value=response)
    with pytest.raises(error_type) as error:
        api.download("crawls", "ws/job/home.jpg")
    assert error.value.code == code


def test_delete_removes_objects_in_bulk_and_returns_the_deleted_names(api, mock):
    route = mock.delete(f"{BASE}/storage/v1/object/crawls").mock(
        return_value=httpx.Response(200, json=[{"name": "ws/job/pages.jsonl.gz", "bucket_id": "crawls"}])
    )
    assert api.delete("crawls", ["ws/job/pages.jsonl.gz", "ws/job/home.jpg"]) == ["ws/job/pages.jsonl.gz"]
    request = route.calls.last.request
    assert json.loads(request.content) == {"prefixes": ["ws/job/pages.jsonl.gz", "ws/job/home.jpg"]}
    assert request.headers["authorization"] == "Bearer access-1"
    assert request.headers["apikey"] == KEY


@pytest.mark.parametrize(
    ("response", "error_type"),
    [
        (httpx.Response(403, json={"statusCode": "403", "error": "Unauthorized", "message": "rls"}), Forbidden),
        (httpx.Response(400, json={"statusCode": "400", "error": "invalid", "message": "bad"}), Rejected),
        (httpx.Response(200, json={"unexpected": True}), ContractViolation),
        (httpx.Response(503, text="down"), ApiUnavailable),
    ],
)
def test_delete_errors_are_typed(api, mock, response, error_type):
    mock.delete(f"{BASE}/storage/v1/object/crawls").mock(return_value=response)
    with pytest.raises(error_type):
        api.delete("crawls", ["ws/job/pages.jsonl.gz"])


def test_tokens_and_password_never_reach_the_logs(api, mock, caplog):
    caplog.set_level(logging.DEBUG)
    mock.post(f"{RPC}/claim_jobs").mock(return_value=httpx.Response(200, json=[]))
    api.claim_jobs(["crawl"], 1, "box-1", 300)
    for secret in (PASSWORD, "access-1", "refresh-1"):
        assert secret not in caplog.text


def test_rpc_names_are_checked(api):
    with pytest.raises(ValueError, match="invalid rpc name"):
        api.rpc("../admin", {})


def test_claimed_rows_that_break_the_contract_are_a_typed_api_error(api, mock):
    mock.post(f"{RPC}/claim_jobs").mock(return_value=httpx.Response(200, json={"not": "a list"}))
    with pytest.raises(ContractViolation, match="invalid_claimed_jobs"):
        api.claim_jobs(["crawl"], 1, "box-1", 300)


def test_a_busy_token_refresh_does_not_block_a_timed_call(api, clock):
    refreshing = threading.Event()
    finish = threading.Event()

    def blocked_refresh(request):
        refreshing.set()
        finish.wait(5)
        return token_response("access-2", "refresh-2", clock)

    with respx.mock(assert_all_called=False) as router:
        router.post(TOKEN_URL).mock(side_effect=[token_response("access-1", "refresh-1", clock), blocked_refresh])
        router.post(f"{RPC}/claim_jobs").mock(return_value=httpx.Response(200, json=[]))
        api.login()
        clock.now += 3600
        slow = threading.Thread(target=api.claim_jobs, args=(["crawl"], 1, "box-1", 300), daemon=True)
        slow.start()
        assert refreshing.wait(5)
        try:
            with pytest.raises(ApiUnavailable, match="auth_busy"):
                api.renew_job(uuid4(), "box-1", 300, timeout=0.05)
        finally:
            finish.set()
            slow.join(5)


def test_an_upload_retried_after_401_resends_the_whole_file(api, mock, tmp_path):
    path = tmp_path / "pages.jsonl.gz"
    path.write_bytes(b"gzip-bytes")
    route = mock.post(f"{BASE}/storage/v1/object/crawls/ws/job/pages.jsonl.gz").mock(
        side_effect=[httpx.Response(401, json={"message": "jwt expired"}), httpx.Response(200, json={})]
    )
    api.upload("crawls", "ws/job/pages.jsonl.gz", path, "application/gzip")
    assert [call.request.read() for call in route.calls] == [b"gzip-bytes", b"gzip-bytes"]


def test_a_job_not_found_sent_as_http_500_is_a_lost_lease(api, mock):
    mock.post(f"{RPC}/renew_job").mock(return_value=postgrest(500, "P0002", "job_not_found"))
    with pytest.raises(LeaseLost, match="job_not_found"):
        api.renew_job(uuid4(), "box-1", 300)


def test_any_httpx_error_is_transient(api, mock):
    mock.post(f"{RPC}/claim_jobs").mock(side_effect=httpx.DecodingError("garbled"))
    with pytest.raises(ApiUnavailable, match="DecodingError"):
        api.claim_jobs(["crawl"], 1, "box-1", 300)


@pytest.mark.parametrize("status", [408, 429, 500, 502, 404])
def test_auth_server_trouble_at_login_is_transient(api, status):
    with respx.mock() as router:
        router.post(TOKEN_URL).mock(return_value=httpx.Response(status, json={"error_code": "over_request_rate_limit"}))
        with pytest.raises(ApiUnavailable):
            api.login()


@pytest.mark.parametrize("status", [400, 401, 403])
def test_only_credential_answers_reject_the_login(api, status):
    with respx.mock() as router:
        router.post(TOKEN_URL).mock(return_value=httpx.Response(status, json={"error_code": "invalid_credentials"}))
        with pytest.raises(LoginRejected, match="invalid_credentials"):
            api.login()


def test_a_slow_token_refresh_spends_the_same_renewal_deadline(api, clock):
    def slow_refresh(request):
        time.sleep(0.15)
        return token_response("access-2", "refresh-2", clock)

    with respx.mock(assert_all_called=False) as router:
        router.post(TOKEN_URL).mock(
            side_effect=[token_response("access-1", "refresh-1", clock), slow_refresh, slow_refresh]
        )
        renew = router.post(f"{RPC}/renew_job").mock(return_value=httpx.Response(200, json="2026-12-03T10:05:00+00:00"))
        api.login()
        clock.now += 3600
        with pytest.raises(ApiUnavailable, match="deadline_passed"):
            api.renew_job(uuid4(), "box-1", 300, timeout=0.1)
    assert renew.calls.call_count == 0


def test_claimed_rows_are_validated_one_by_one(api, mock):
    good, bad = uuid4(), uuid4()
    rows = [
        {"id": str(good), "kind": "crawl", "attempts": 1, "max_attempts": 5, "locked_until": "2026-12-03T10:00:00Z"},
        {"id": str(bad), "kind": "crawl", "attempts": "many"},
        {"kind": "crawl"},
    ]
    mock.post(f"{RPC}/claim_jobs").mock(return_value=httpx.Response(200, json=rows))
    claimed = api.claim_jobs(["crawl"], 3, "box-1", 300)
    assert [job.id for job in claimed.jobs] == [good]
    assert claimed.invalid_ids == [bad]
    assert claimed.unreadable == 1


def test_masked_values_and_their_encoded_forms_are_redacted(api):
    api.mask("key with/slash", None)
    assert api.redact("a key with/slash b key%20with%2Fslash c key+with%2Fslash") == "a *** b *** c ***"


@pytest.mark.parametrize(("error", "retry"), [(Invalid("x"), False), (Conflict("x"), True), (Rejected("x"), True)])
def test_the_sqlstate_class_decides_whether_a_refused_job_retries(error, retry):
    assert error.retry_job is retry
