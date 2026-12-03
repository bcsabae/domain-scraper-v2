from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest
import respx

from outreach_worker.errors import Conflict, Invalid
from outreach_worker.handlers import JobCancelled, JobFailure
from outreach_worker.kinds import gmail_sync
from outreach_worker.kinds.gmail_sync import sync_handler
from tests.gmail_fakes import API, SECRET_REF, SENDER_EMAIL, STORED_TOKEN, gmail_message, mail_account, mock_login
from tests.kind_fakes import handler_control
from tests.provider_fakes import provider_setup
from tests.worker_fakes import FakeApi, make_job

OTHER_IDENTITY = "sales@agency.example"
IDENTITIES = [{"id": "identity-1", "email": SENDER_EMAIL}, {"id": "identity-2", "email": OTHER_IDENTITY}]
REPLY = gmail_message(
    "m-reply",
    "Kovács Béla <Bela@Shop.example>",
    f"Csaba <{SENDER_EMAIL}>",
    "Re: Webshop ötlet",
    "Köszönöm, hívjon holnap.",
    internal_date="1764752000000",
    thread_id="t-1",
    in_reply_to="<out-1@mail.gmail.com>",
)
SENT = gmail_message(
    "m-sent",
    f"Csaba Kovács <{SENDER_EMAIL}>",
    "anna@tiles.example",
    "Ajánlat",
    "Szia Anna!",
    internal_date="1764751000000",
    thread_id="t-2",
    labels=("SENT",),
)
TO_SALES = gmail_message(
    "m-sales", "buyer@corp.example", OTHER_IDENTITY, "Árajánlat kérés", "Kérek ajánlatot", html=True
)
DRAFT = gmail_message("m-draft", SENDER_EMAIL, "x@y.example", "Draft", "draft", labels=("DRAFT",))
SPAM = gmail_message("m-spam", "spam@spam.example", SENDER_EMAIL, "Win", "win", labels=("SPAM", "INBOX"))
UNRELATED = gmail_message("m-news", "news@list.example", "list@list.example", "News", "news")
MESSAGES = {message["id"]: message for message in (REPLY, SENT, TO_SALES, DRAFT, SPAM, UNRELATED)}


def mock_messages(router: respx.MockRouter) -> None:
    for message_id, message in MESSAGES.items():
        router.get(f"{API}/messages/{message_id}").mock(return_value=httpx.Response(200, json=message))


def listing(ids: list[str], token: str | None = None) -> httpx.Response:
    body = {"messages": [{"id": i, "threadId": f"t-{i}"} for i in ids], "resultSizeEstimate": len(ids)}
    return httpx.Response(200, json=body | ({"nextPageToken": token} if token else {}))


def sync_job(cursor: str | None = None, identities: list[dict] = IDENTITIES):
    context = {"mail_account": mail_account(sync_cursor=cursor), "sender_identities": identities}
    return make_job("sync", payload={"mail_account_id": "account-1"}, context=context)


def all_relevant(args: dict) -> dict:
    return {"relevant": [item["key"] for item in args["p_items"]]}


def run(job, tmp_path: Path, api: FakeApi) -> dict:
    api.secrets[SECRET_REF] = STORED_TOKEN
    api.rpc_results.setdefault("save_messages", 1)
    api.rpc_results.setdefault("sync_relevance", all_relevant)
    return sync_handler(provider_setup())(job, handler_control(api, tmp_path))


def relevance_requests(api: FakeApi) -> list[dict]:
    return [args for name, args in api.args_of("rpc") if name == "sync_relevance"]


def formats(route) -> list[str]:
    return [call.request.url.params["format"] for call in route.calls]


def saves(api: FakeApi) -> list[dict]:
    return [args for name, args in api.args_of("rpc") if name == "save_messages"]


def at(millis: str) -> str:
    return datetime.fromtimestamp(int(millis) / 1000, UTC).isoformat()


@respx.mock
def test_first_sync_lists_fourteen_days_and_saves_per_identity(tmp_path: Path) -> None:
    mock_login(respx.mock, history_id="905000")
    mock_messages(respx.mock)
    route = respx.get(f"{API}/messages")
    route.side_effect = [
        listing(["m-reply", "m-sent", "m-draft"], token="page-2"),
        listing(["m-sales", "m-spam", "m-news"]),
    ]
    api = FakeApi()
    result = run(sync_job(), tmp_path, api)
    assert [call.request.url.params.get("q") for call in route.calls] == ["newer_than:14d", "newer_than:14d"]
    assert route.calls[1].request.url.params["pageToken"] == "page-2"
    first, second = saves(api)
    assert (first["p_sender_identity_id"], first["p_cursor"]) == ("identity-1", None)
    assert (second["p_sender_identity_id"], second["p_cursor"]) == ("identity-2", None)
    assert first["p_worker"] == "holder:1"
    assert first["p_messages"] == [
        {
            "direction": "out",
            "to_email": "anna@tiles.example",
            "sent_at": at("1764751000000"),
            "provider_message_id": "m-sent",
            "rfc822_message_id": "<m-sent@mail.example>",
            "thread_id": "t-2",
            "from_email": SENDER_EMAIL,
            "subject": "Ajánlat",
            "body": "Szia Anna!",
        },
        {
            "direction": "in",
            "to_email": SENDER_EMAIL,
            "received_at": at("1764752000000"),
            "provider_message_id": "m-reply",
            "rfc822_message_id": "<m-reply@mail.example>",
            "in_reply_to": "<out-1@mail.gmail.com>",
            "thread_id": "t-1",
            "from_email": "bela@shop.example",
            "subject": "Re: Webshop ötlet",
            "body": "Köszönöm, hívjon holnap.",
        },
    ]
    [to_sales] = second["p_messages"]
    assert (to_sales["direction"], to_sales["from_email"], to_sales["body"]) == (
        "in",
        "buyer@corp.example",
        "Kérek ajánlatot",
    )
    assert result == {"scanned": 3, "messages": 3, "saved": 2, "cursor": "905000", "full_sync": True}


@respx.mock
def test_incremental_sync_reads_history_from_the_cursor(tmp_path: Path) -> None:
    mock_login(respx.mock)
    mock_messages(respx.mock)
    history = respx.get(f"{API}/history")
    history.side_effect = [
        httpx.Response(
            200,
            json={
                "history": [{"id": "905010", "messagesAdded": [{"message": {"id": "m-reply", "threadId": "t-1"}}]}],
                "nextPageToken": "h2",
                "historyId": "905020",
            },
        ),
        httpx.Response(
            200,
            json={
                "history": [
                    {"id": "905015", "messages": [{"id": "m-gone"}], "messagesAdded": [{"message": {"id": "m-gone"}}]},
                    {"id": "905016", "messagesAdded": [{"message": {"id": "m-reply"}}]},
                ],
                "historyId": "905030",
            },
        ),
    ]
    respx.get(f"{API}/messages/m-gone").mock(return_value=httpx.Response(404, json={"error": {"code": 404}}))
    listing_route = respx.get(f"{API}/messages")
    api = FakeApi()
    result = run(sync_job(cursor="905000", identities=IDENTITIES[:1]), tmp_path, api)
    params = history.calls[0].request.url.params
    assert (params["startHistoryId"], params["historyTypes"]) == ("905000", "messageAdded")
    assert history.calls[1].request.url.params["pageToken"] == "h2"
    assert not listing_route.called
    [save] = saves(api)
    assert [item["provider_message_id"] for item in save["p_messages"]] == ["m-reply"]
    assert save["p_cursor"] is None
    assert result == {"scanned": 1, "messages": 1, "saved": 1, "cursor": "905030", "full_sync": False}


@respx.mock
def test_expired_history_falls_back_to_the_listing(tmp_path: Path) -> None:
    mock_login(respx.mock, history_id="999000")
    mock_messages(respx.mock)
    respx.get(f"{API}/history").mock(return_value=httpx.Response(404, json={"error": {"code": 404}}))
    respx.get(f"{API}/messages").mock(return_value=listing(["m-reply"]))
    api = FakeApi()
    result = run(sync_job(cursor="1"), tmp_path, api)
    assert (result["full_sync"], result["cursor"]) == (True, "999000")
    assert saves(api)[-1]["p_cursor"] is None


@respx.mock
def test_cc_counts_as_mail_to_the_identity(tmp_path: Path) -> None:
    mock_login(respx.mock)
    copied = gmail_message("m-cc", "boss@shop.example", "other@shop.example", "Re", "ok", cc=SENDER_EMAIL)
    respx.get(f"{API}/messages/m-cc").mock(return_value=httpx.Response(200, json=copied))
    respx.get(f"{API}/messages").mock(return_value=listing(["m-cc"]))
    api = FakeApi()
    run(sync_job(identities=IDENTITIES[:1]), tmp_path, api)
    [item] = saves(api)[0]["p_messages"]
    assert (item["direction"], item["to_email"]) == ("in", SENDER_EMAIL)


@respx.mock
def test_mailbox_without_identities_completes_with_the_new_cursor(tmp_path: Path) -> None:
    mock_login(respx.mock, history_id="907000")
    listing_route = respx.get(f"{API}/messages")
    api = FakeApi()
    result = run(sync_job(cursor="905000", identities=[]), tmp_path, api)
    assert result == {"scanned": 0, "messages": 0, "saved": 0, "cursor": "907000", "full_sync": False}
    assert not listing_route.called
    assert saves(api) == []


@pytest.mark.parametrize(
    ("refusal", "retry"), [(Invalid("provider_message_id_required"), False), (Conflict("send_in_progress"), True)]
)
@respx.mock
def test_a_refused_save_fails_and_retries_only_a_conflict(tmp_path: Path, refusal, retry: bool) -> None:
    mock_login(respx.mock)
    mock_messages(respx.mock)
    respx.get(f"{API}/messages").mock(return_value=listing(["m-reply"]))
    api = FakeApi(rpc_results={"save_messages": refusal})
    with pytest.raises(JobFailure) as raised:
        run(sync_job(identities=IDENTITIES[:1]), tmp_path, api)
    assert (raised.value.reason, raised.value.retry) == (refusal.code, retry)


@respx.mock
def test_cancelled_sync_stops_before_fetching_messages(tmp_path: Path) -> None:
    mock_login(respx.mock)
    respx.get(f"{API}/messages").mock(return_value=listing(["m-reply"]))
    fetch = respx.get(f"{API}/messages/m-reply")
    api = FakeApi(secrets={SECRET_REF: STORED_TOKEN})
    control = handler_control(api, tmp_path)
    control.cancelled.set()
    with pytest.raises(JobCancelled):
        sync_handler(provider_setup())(sync_job(), control)
    assert not fetch.called
    assert saves(api) == []


@respx.mock
def test_mismatched_mailbox_is_refused_before_reading_mail(tmp_path: Path) -> None:
    mock_login(respx.mock, email="private@gmail.com")
    listing_route = respx.get(f"{API}/messages")
    with pytest.raises(JobFailure) as raised:
        run(sync_job(), tmp_path, FakeApi())
    assert (raised.value.reason, raised.value.retry) == ("mailbox_account_mismatch", False)
    assert not listing_route.called


def test_invalid_identities_fail(tmp_path: Path) -> None:
    with pytest.raises(JobFailure) as raised:
        run(sync_job(identities=[{"id": "x"}]), tmp_path, FakeApi())
    assert (raised.value.reason, raised.value.retry) == (
        "invalid_sender_identities_context: 0.email: Field required",
        False,
    )


@respx.mock
def test_only_relevant_messages_are_downloaded_in_full_and_saved(tmp_path: Path) -> None:
    mock_login(respx.mock)
    reply = respx.get(f"{API}/messages/m-reply").mock(return_value=httpx.Response(200, json=REPLY))
    sent = respx.get(f"{API}/messages/m-sent").mock(return_value=httpx.Response(200, json=SENT))
    news = respx.get(f"{API}/messages/m-news").mock(return_value=httpx.Response(200, json=UNRELATED))
    respx.get(f"{API}/messages").mock(return_value=listing(["m-reply", "m-sent", "m-news"]))
    api = FakeApi(rpc_results={"sync_relevance": {"relevant": ["m-reply"]}})
    result = run(sync_job(identities=IDENTITIES[:1]), tmp_path, api)
    [request] = relevance_requests(api)
    assert (request["p_worker"], request["p_items"]) == (
        "holder:1",
        [
            {"key": "m-reply", "from_email": "bela@shop.example", "to_emails": [SENDER_EMAIL], "thread_id": "t-1"},
            {"key": "m-sent", "from_email": SENDER_EMAIL, "to_emails": ["anna@tiles.example"], "thread_id": "t-2"},
        ],
    )
    assert reply.calls[0].request.url.params.get_list("metadataHeaders") == ["From", "To", "Cc"]
    assert (formats(reply), formats(sent), formats(news)) == (["metadata", "full"], ["metadata"], ["metadata"])
    [save] = saves(api)
    assert [item["provider_message_id"] for item in save["p_messages"]] == ["m-reply"]
    assert (result["scanned"], result["messages"]) == (2, 1)


@respx.mock
def test_nothing_relevant_saves_nothing_and_still_moves_the_cursor(tmp_path: Path) -> None:
    mock_login(respx.mock, history_id="910000")
    mock_messages(respx.mock)
    respx.get(f"{API}/messages").mock(return_value=listing(["m-reply"]))
    api = FakeApi(rpc_results={"sync_relevance": {"relevant": []}})
    result = run(sync_job(), tmp_path, api)
    assert saves(api) == []
    assert (result["messages"], result["cursor"]) == (0, "910000")


@respx.mock
def test_messages_are_saved_in_fixed_size_chunks(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(gmail_sync, "SAVE_CHUNK_SIZE", 1)
    mock_login(respx.mock)
    mock_messages(respx.mock)
    respx.get(f"{API}/messages").mock(return_value=listing(["m-reply", "m-sent"]))
    api = FakeApi()
    result = run(sync_job(identities=IDENTITIES[:1]), tmp_path, api)
    assert [[item["provider_message_id"] for item in save["p_messages"]] for save in saves(api)] == [
        ["m-sent"],
        ["m-reply"],
    ]
    assert result["saved"] == 2


@respx.mock
def test_a_malformed_relevance_answer_retries(tmp_path: Path) -> None:
    mock_login(respx.mock)
    mock_messages(respx.mock)
    respx.get(f"{API}/messages").mock(return_value=listing(["m-reply"]))
    with pytest.raises(JobFailure) as raised:
        run(sync_job(), tmp_path, FakeApi(rpc_results={"sync_relevance": {"keys": []}}))
    assert (raised.value.reason, raised.value.retry) == ("invalid_sync_relevance: relevant: Field required", True)
