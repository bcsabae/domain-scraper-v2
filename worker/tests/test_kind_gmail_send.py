from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import parse_qs

import httpx
import pytest
import respx

from outreach_worker.environment import SettingsError
from outreach_worker.handlers import JobFailure
from outreach_worker.kinds.gmail_send import SENT_CANDIDATES_LIMIT, SENT_LOOKBACK, SendHandler, send_handler
from outreach_worker.kinds.providers import gmail
from tests.gmail_fakes import (
    ACCESS_TOKEN,
    API,
    REFRESH_TOKEN,
    SECRET_REF,
    SENDER_EMAIL,
    STORED_TOKEN,
    TOKEN_URL,
    decoded_raw,
    mail_account,
    metadata_response,
    mock_login,
)
from tests.kind_fakes import HandlerApi, handler_control
from tests.provider_fakes import PROVIDER_ENVIRONMENT, provider_setup
from tests.worker_fakes import make_job

SIGNATURE = '<table><tr><td><b>Csaba</b><br><a href="https://agency.example">agency.example</a></td></tr></table>'
BODY = "Kedves Béla,\n\nláttam a webshopotokat & <kosár> oldalt.\n\nÜdv"
OUR_MESSAGE_ID = "<msg-1@agency.example>"
SENT_SEARCH = "rfc822msgid:msg-1@agency.example in:sent"
DRAFT_SEARCH = "rfc822msgid:msg-1@agency.example"
NOW = datetime(2026, 12, 3, 10, 0, tzinfo=UTC)
WINDOW_START = NOW - SENT_LOOKBACK
RECENT_MILLIS = str(int((NOW - SENT_LOOKBACK / 2).timestamp() * 1000))
TOO_OLD_MILLIS = str(int((WINDOW_START.timestamp() - 1) * 1000))
FALLBACK_SEARCH = f"in:sent to:bela@shop.example after:{int(WINDOW_START.timestamp())}"


def message(**overrides) -> dict:
    values = {
        "id": "msg-1",
        "to_email": "bela@shop.example",
        "subject": "Webshop ötlet",
        "body": BODY,
        "provider_draft_id": None,
        "thread_id": None,
        "in_reply_to": None,
    }
    return values | overrides


def send_job(action: str, message_values: dict | None = None, signature: str | None = SIGNATURE, **account):
    context = {
        "message": message_values or message(),
        "sender": {
            "id": "sender-1",
            "email": SENDER_EMAIL,
            "display_name": "Csaba Kovács",
            "signature_html": signature,
        },
        "mail_account": mail_account(**account),
    }
    return make_job("send", payload={"message_id": "msg-1", "action": action}, context=context)


def api_with_token(token: str = STORED_TOKEN) -> HandlerApi:
    return HandlerApi(secrets={SECRET_REF: token})


def run(job, tmp_path: Path, api: HandlerApi | None = None) -> dict:
    handler = SendHandler(gmail.PLUGIN.required(provider_setup()), clock=lambda: NOW)
    return handler(job, handler_control(api or api_with_token(), tmp_path))


def failure_of(job, tmp_path: Path, api: HandlerApi | None = None) -> JobFailure:
    with pytest.raises(JobFailure) as raised:
        run(job, tmp_path, api)
    return raised.value


def sent_json(route: respx.Route) -> dict:
    return json.loads(route.calls.last.request.content)


def mock_search(router: respx.MockRouter, found: list[str] | None = None) -> respx.Route:
    messages = [{"id": message_id, "threadId": "t-found"} for message_id in found or []]
    body = {"messages": messages, "resultSizeEstimate": len(messages)} if messages else {"resultSizeEstimate": 0}
    return router.get(f"{API}/messages", params={"q": SENT_SEARCH}).mock(return_value=httpx.Response(200, json=body))


def mock_fallback(router: respx.MockRouter, candidates: list[tuple[str, str]] | None = None) -> respx.Route:
    messages = [{"id": message_id, "threadId": thread_id} for message_id, thread_id in candidates or []]
    body = {"messages": messages, "resultSizeEstimate": len(messages)} if messages else {"resultSizeEstimate": 0}
    params = {"q": FALLBACK_SEARCH, "maxResults": str(SENT_CANDIDATES_LIMIT)}
    return router.get(f"{API}/messages", params=params).mock(return_value=httpx.Response(200, json=body))


def sent_details(
    message_id: str,
    subject: str = "Webshop ötlet",
    to: str = "Kovács Béla <Bela@Shop.example>",
    internal_date: str = RECENT_MILLIS,
    thread_id: str = "t-found",
) -> httpx.Response:
    headers = [{"name": "Subject", "value": subject}, {"name": "To", "value": to}]
    return httpx.Response(
        200,
        json={
            "id": message_id,
            "threadId": thread_id,
            "labelIds": ["SENT"],
            "internalDate": internal_date,
            "payload": {"headers": headers},
        },
    )


def mock_drafts(router: respx.MockRouter, drafts: list[dict] | None = None) -> respx.Route:
    body = {"drafts": drafts, "resultSizeEstimate": len(drafts)} if drafts else {"resultSizeEstimate": 0}
    return router.get(f"{API}/drafts", params={"q": DRAFT_SEARCH}).mock(return_value=httpx.Response(200, json=body))


@respx.mock
def test_create_draft_refreshes_checks_the_mailbox_and_builds_the_message(tmp_path: Path) -> None:
    token = mock_login(respx.mock)
    mock_drafts(respx.mock)
    drafts = respx.post(f"{API}/drafts").mock(
        return_value=httpx.Response(
            200, json={"id": "r-123", "message": {"id": "m-123", "threadId": "t-123", "labelIds": ["DRAFT"]}}
        )
    )
    result = run(send_job("create_draft"), tmp_path)
    form = parse_qs(token.calls.last.request.content.decode())
    assert form["grant_type"] == ["refresh_token"]
    assert form["refresh_token"] == [REFRESH_TOKEN]
    assert form["client_id"] == [PROVIDER_ENVIRONMENT["GOOGLE_CLIENT_ID"]]
    assert form["client_secret"] == [PROVIDER_ENVIRONMENT["GOOGLE_CLIENT_SECRET"]]
    assert drafts.calls.last.request.headers["Authorization"] == f"Bearer {ACCESS_TOKEN}"
    body = sent_json(drafts)
    assert "threadId" not in body["message"]
    email = decoded_raw(body["message"]["raw"])
    assert email["From"] == f"Csaba Kovács <{SENDER_EMAIL}>"
    assert (email["To"], email["Subject"]) == ("bela@shop.example", "Webshop ötlet")
    assert email["Message-ID"] == OUR_MESSAGE_ID
    assert email.get_body(("plain",)).get_content().rstrip("\n") == BODY
    html = email.get_body(("html",)).get_content()
    assert html.rstrip("\n") == (
        "<div>Kedves Béla,<br><br>láttam a webshopotokat &amp; &lt;kosár&gt; oldalt.<br><br>Üdv</div>"
        f"<br>--<br>{SIGNATURE}"
    )
    assert result == {"provider_draft_id": "r-123", "rfc822_message_id": OUR_MESSAGE_ID, "thread_id": "t-123"}


@respx.mock
def test_an_existing_draft_with_our_message_id_is_reused(tmp_path: Path) -> None:
    mock_login(respx.mock)
    mock_drafts(respx.mock, [{"id": "r-old", "message": {"id": "m-old", "threadId": "t-old"}}])
    create = respx.post(f"{API}/drafts")
    result = run(send_job("create_draft"), tmp_path)
    assert not create.called
    assert result == {"provider_draft_id": "r-old", "rfc822_message_id": OUR_MESSAGE_ID, "thread_id": "t-old"}


@respx.mock
def test_message_without_signature_is_plain_text_only(tmp_path: Path) -> None:
    mock_login(respx.mock)
    mock_drafts(respx.mock)
    drafts = respx.post(f"{API}/drafts").mock(
        return_value=httpx.Response(200, json={"id": "r-1", "message": {"id": "m-1", "threadId": "t-1"}})
    )
    run(send_job("create_draft", signature=None), tmp_path)
    email = decoded_raw(sent_json(drafts)["message"]["raw"])
    assert email.get_content_type() == "text/plain"


@respx.mock
def test_send_uses_the_existing_draft(tmp_path: Path) -> None:
    mock_login(respx.mock)
    send = respx.post(f"{API}/drafts/send").mock(
        return_value=httpx.Response(200, json={"id": "m-777", "threadId": "t-777", "labelIds": ["SENT"]})
    )
    respx.get(f"{API}/messages/m-777").mock(return_value=metadata_response("m-777", "1764755000000"))
    result = run(send_job("send", message(provider_draft_id="r-777")), tmp_path)
    assert sent_json(send) == {"id": "r-777"}
    assert result == {
        "provider_message_id": "m-777",
        "rfc822_message_id": OUR_MESSAGE_ID,
        "thread_id": "t-777",
        "sent_at": datetime.fromtimestamp(1764755000, UTC).isoformat(),
    }


@respx.mock
def test_a_draft_already_sent_is_found_by_our_message_id(tmp_path: Path) -> None:
    mock_login(respx.mock)
    respx.post(f"{API}/drafts/send").mock(return_value=httpx.Response(404, json={"error": {"code": 404}}))
    mock_search(respx.mock, ["m-earlier"])
    respx.get(f"{API}/messages/m-earlier").mock(return_value=metadata_response("m-earlier"))
    raw_send = respx.post(f"{API}/messages/send")
    result = run(send_job("send", message(provider_draft_id="r-gone")), tmp_path)
    assert (result["provider_message_id"], result["thread_id"]) == ("m-earlier", "thread-sent")
    assert not raw_send.called


@respx.mock
def test_missing_draft_never_sent_fails_without_sending_again(tmp_path: Path) -> None:
    mock_login(respx.mock)
    respx.post(f"{API}/drafts/send").mock(return_value=httpx.Response(404, json={"error": {"code": 404}}))
    mock_search(respx.mock)
    mock_fallback(respx.mock)
    raw_send = respx.post(f"{API}/messages/send")
    failure = failure_of(send_job("send", message(provider_draft_id="r-gone")), tmp_path)
    assert (failure.reason, failure.retry) == ("draft_not_found", False)
    assert not raw_send.called


@respx.mock
def test_send_without_draft_sends_the_raw_message_once_in_its_thread(tmp_path: Path) -> None:
    mock_login(respx.mock)
    search = mock_search(respx.mock)
    fallback = mock_fallback(respx.mock)
    send = respx.post(f"{API}/messages/send").mock(
        return_value=httpx.Response(200, json={"id": "m-900", "threadId": "t-1", "labelIds": ["SENT"]})
    )
    respx.get(f"{API}/messages/m-900").mock(return_value=metadata_response("m-900"))
    values = message(thread_id="t-1", in_reply_to="<orig-1@shop.example>", subject="Re: Webshop ötlet")
    result = run(send_job("send", values), tmp_path)
    assert search.called and fallback.called
    body = sent_json(send)
    assert body["threadId"] == "t-1"
    email = decoded_raw(body["raw"])
    assert (email["In-Reply-To"], email["References"]) == ("<orig-1@shop.example>", "<orig-1@shop.example>")
    assert email["Message-ID"] == OUR_MESSAGE_ID
    assert (result["provider_message_id"], result["rfc822_message_id"]) == ("m-900", OUR_MESSAGE_ID)


@respx.mock
def test_a_retry_after_the_mail_went_out_does_not_send_again(tmp_path: Path) -> None:
    mock_login(respx.mock)
    mock_search(respx.mock, ["m-first"])
    respx.get(f"{API}/messages/m-first").mock(return_value=metadata_response("m-first", "1764755000000"))
    raw_send = respx.post(f"{API}/messages/send")
    result = run(send_job("send"), tmp_path)
    assert not raw_send.called
    assert result == {
        "provider_message_id": "m-first",
        "rfc822_message_id": OUR_MESSAGE_ID,
        "thread_id": "thread-sent",
        "sent_at": datetime.fromtimestamp(1764755000, UTC).isoformat(),
    }


@respx.mock
def test_sent_message_is_reported_even_when_details_cannot_be_read(tmp_path: Path) -> None:
    mock_login(respx.mock)
    mock_search(respx.mock)
    mock_fallback(respx.mock)
    respx.post(f"{API}/messages/send").mock(return_value=httpx.Response(200, json={"id": "m-5", "threadId": "t-5"}))
    respx.get(f"{API}/messages/m-5").mock(return_value=httpx.Response(503))
    result = run(send_job("send"), tmp_path)
    assert {key: result[key] for key in ("provider_message_id", "rfc822_message_id", "thread_id")} == {
        "provider_message_id": "m-5",
        "rfc822_message_id": OUR_MESSAGE_ID,
        "thread_id": "t-5",
    }
    assert result["details_unavailable"] is True
    assert result["sent_at"] == NOW.isoformat()


@respx.mock
def test_a_message_id_rewritten_by_gmail_is_found_by_recipient_and_subject(tmp_path: Path) -> None:
    mock_login(respx.mock)
    mock_search(respx.mock)
    mock_fallback(respx.mock, [("m-rewritten", "t-found")])
    respx.get(f"{API}/messages/m-rewritten").mock(
        return_value=sent_details("m-rewritten", subject="=?utf-8?q?Webshop_=C3=B6tlet?=")
    )
    raw_send = respx.post(f"{API}/messages/send")
    result = run(send_job("send"), tmp_path)
    assert not raw_send.called
    assert (result["provider_message_id"], result["rfc822_message_id"]) == ("m-rewritten", OUR_MESSAGE_ID)


@respx.mock
def test_a_sent_draft_whose_message_id_was_rewritten_is_not_a_missing_draft(tmp_path: Path) -> None:
    mock_login(respx.mock)
    respx.post(f"{API}/drafts/send").mock(return_value=httpx.Response(404, json={"error": {"code": 404}}))
    mock_search(respx.mock)
    mock_fallback(respx.mock, [("m-draft-sent", "t-draft")])
    respx.get(f"{API}/messages/m-draft-sent").mock(return_value=sent_details("m-draft-sent", thread_id="t-draft"))
    raw_send = respx.post(f"{API}/messages/send")
    result = run(send_job("send", message(provider_draft_id="r-gone", thread_id="t-draft")), tmp_path)
    assert result["provider_message_id"] == "m-draft-sent"
    assert not raw_send.called


@respx.mock
def test_sent_mail_of_another_thread_subject_recipient_or_day_does_not_stop_the_send(tmp_path: Path) -> None:
    mock_login(respx.mock)
    mock_search(respx.mock)
    mock_fallback(
        respx.mock, [("m-other-thread", "t-9"), ("m-other-subject", "t-1"), ("m-other-to", "t-1"), ("m-old", "t-1")]
    )
    other_thread = respx.get(f"{API}/messages/m-other-thread")
    respx.get(f"{API}/messages/m-other-subject").mock(return_value=sent_details("m-other-subject", subject="Webshop"))
    respx.get(f"{API}/messages/m-other-to").mock(return_value=sent_details("m-other-to", to="anna@shop.example"))
    respx.get(f"{API}/messages/m-old").mock(return_value=sent_details("m-old", internal_date=TOO_OLD_MILLIS))
    send = respx.post(f"{API}/messages/send").mock(return_value=httpx.Response(200, json={"id": "m-new"}))
    respx.get(f"{API}/messages/m-new").mock(return_value=metadata_response("m-new"))
    result = run(send_job("send", message(thread_id="t-1")), tmp_path)
    assert send.called
    assert not other_thread.called
    assert result["provider_message_id"] == "m-new"


@respx.mock
def test_tokens_are_masked_for_the_job(tmp_path: Path) -> None:
    mock_login(respx.mock)
    mock_drafts(respx.mock)
    respx.post(f"{API}/drafts").mock(return_value=httpx.Response(200, json={"id": "r-1", "message": {"id": "m-1"}}))
    api = api_with_token()
    run(send_job("create_draft"), tmp_path, api)
    assert api.masked == [REFRESH_TOKEN, ACCESS_TOKEN]


@respx.mock
def test_other_google_account_is_refused(tmp_path: Path) -> None:
    mock_login(respx.mock, email="someone.else@gmail.com")
    drafts = respx.post(f"{API}/drafts")
    failure = failure_of(send_job("create_draft"), tmp_path)
    assert (failure.reason, failure.retry) == ("mailbox_account_mismatch", False)
    assert not drafts.called


@respx.mock
def test_revoked_grant_needs_reauth(tmp_path: Path) -> None:
    respx.post(TOKEN_URL).mock(
        return_value=httpx.Response(400, json={"error": "invalid_grant", "error_description": "Token revoked."})
    )
    failure = failure_of(send_job("create_draft"), tmp_path)
    assert (failure.reason, failure.retry) == ("mailbox_reauth_required", False)


@respx.mock
def test_rejected_client_fails_without_retry(tmp_path: Path) -> None:
    respx.post(TOKEN_URL).mock(return_value=httpx.Response(401, json={"error": "invalid_client"}))
    failure = failure_of(send_job("create_draft"), tmp_path)
    assert (failure.reason, failure.retry) == ("gmail_token_refresh_rejected", False)


@respx.mock
def test_token_endpoint_outage_retries(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("google.auth._exponential_backoff.time.sleep", lambda seconds: None)
    respx.post(TOKEN_URL).mock(return_value=httpx.Response(503, json={"error": "internal_failure"}))
    failure = failure_of(send_job("create_draft"), tmp_path)
    assert (failure.reason, failure.retry) == ("gmail_token_refresh_unavailable", True)


@respx.mock
def test_token_endpoint_unreachable_retries(tmp_path: Path) -> None:
    respx.post(TOKEN_URL).mock(side_effect=httpx.ConnectError("refused"))
    failure = failure_of(send_job("create_draft"), tmp_path)
    assert failure.retry is True
    assert failure.reason.startswith("gmail_unreachable")


@respx.mock
def test_unauthorized_api_call_after_refresh_needs_reauth(tmp_path: Path) -> None:
    respx.post(TOKEN_URL).mock(
        return_value=httpx.Response(200, json={"access_token": "ya29.other-token", "expires_in": 3599})
    )
    respx.get(f"{API}/profile").mock(return_value=httpx.Response(401, json={"error": {"code": 401}}))
    failure = failure_of(send_job("create_draft"), tmp_path)
    assert (failure.reason, failure.retry) == ("mailbox_reauth_required", False)


@pytest.mark.parametrize(
    ("response", "reason", "retry"),
    [
        (
            httpx.Response(403, json={"error": {"code": 403, "errors": [{"reason": "userRateLimitExceeded"}]}}),
            "gmail_unavailable: rate limited",
            True,
        ),
        (
            httpx.Response(403, json={"error": {"code": 403, "errors": [{"reason": "insufficientPermissions"}]}}),
            "gmail_auth_rejected: http 403",
            False,
        ),
        (httpx.Response(500), "gmail_unavailable: http 500", True),
        (httpx.Response(400, json={"error": {"code": 400}}), "gmail_request_rejected: http 400", False),
    ],
)
@respx.mock
def test_api_errors(tmp_path: Path, response: httpx.Response, reason: str, retry: bool) -> None:
    mock_login(respx.mock)
    mock_drafts(respx.mock)
    respx.post(f"{API}/drafts").mock(return_value=response)
    failure = failure_of(send_job("create_draft"), tmp_path)
    assert (failure.reason, failure.retry) == (reason, retry)


@pytest.mark.parametrize("stored", [json.dumps({"access_token": "only"}), "not json"])
def test_stored_token_without_refresh_token_needs_reauth(tmp_path: Path, stored: str) -> None:
    failure = failure_of(send_job("create_draft"), tmp_path, api_with_token(stored))
    assert (failure.reason, failure.retry) == ("mailbox_reauth_required", False)


def test_unreadable_secret_fails(tmp_path: Path) -> None:
    failure = failure_of(send_job("create_draft"), tmp_path, HandlerApi())
    assert (failure.reason, failure.retry) == ("secret_unavailable: mailbox_token", False)


@pytest.mark.parametrize(
    ("account", "reason"),
    [
        ({"provider": "imap"}, "unsupported_mail_provider: imap"),
        ({"secret_ref": None}, "mailbox_not_connected"),
    ],
)
def test_unusable_mail_accounts_fail(tmp_path: Path, account: dict, reason: str) -> None:
    failure = failure_of(send_job("create_draft", **account), tmp_path)
    assert (failure.reason, failure.retry) == (reason, False)


def test_unknown_action_and_bad_headers_fail(tmp_path: Path) -> None:
    failure = failure_of(send_job("schedule"), tmp_path)
    assert (failure.reason, failure.retry) == ("invalid_send_action: schedule", False)
    with respx.mock:
        mock_login(respx.mock)
        failure = failure_of(send_job("send", message(subject="Hi\r\nBcc: all@example.com")), tmp_path)
    assert (failure.reason, failure.retry) == ("invalid_message_headers", False)


def test_factory_needs_the_google_client() -> None:
    with pytest.raises(SettingsError, match="GOOGLE_CLIENT_SECRET"):
        send_handler(provider_setup(GOOGLE_CLIENT_SECRET=""))
