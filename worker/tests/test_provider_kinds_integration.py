from __future__ import annotations

import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx
import pytest
import respx

from outreach_worker.client import ApiClient
from outreach_worker.handlers import Handler, JobControl
from outreach_worker.kinds.enrich import enrich_handler
from outreach_worker.kinds.gmail_send import SENT_CANDIDATES_LIMIT, send_handler
from outreach_worker.kinds.gmail_sync import sync_handler
from outreach_worker.kinds.registry import registry_handler
from tests.gmail_fakes import API, STORED_TOKEN, gmail_message, metadata_response, mock_login
from tests.provider_fakes import PROVIDER_ENVIRONMENT, provider_setup
from tests.stack import Stack, Workspace, company_row, sql, throwaway_workspace
from tests.test_kind_enrich_maps import page, place
from tests.test_kind_registry import PACK_CONFIG, REGISTRY_ANSWER

pytestmark = pytest.mark.integration

LEASE_SECONDS = 120


@pytest.fixture(scope="module")
def workspace(stack: Stack) -> Iterator[Workspace]:
    with throwaway_workspace(stack) as created:
        yield created


@pytest.fixture(scope="module", autouse=True)
def fields(owner_api: ApiClient) -> None:
    for key, kind in (("employees", "number"), ("ceo_name", "text"), ("is_serious", "boolean"), ("profile", "text")):
        owner_api.rpc("define_field", {"p_entity": "company", "p_key": key, "p_label": key, "p_type": kind})


@pytest.fixture
def local_stack() -> Iterator[respx.MockRouter]:
    with respx.mock(assert_all_called=False) as router:
        router.route(host="127.0.0.1").pass_through()
        yield router


def run_one(worker_api: ApiClient, kind: str, handler: Handler, tmp_path: Path) -> dict[str, Any]:
    holder = f"provider-test:{uuid.uuid4().hex[:8]}"
    [job] = worker_api.claim_jobs([kind], 1, holder, LEASE_SECONDS).jobs
    tmp_path.mkdir(parents=True, exist_ok=True)
    result = handler(job, JobControl(worker_api, holder, tmp_path))
    worker_api.complete_job(job.id, holder, result)
    return result


def save_enricher(owner_api: ApiClient, values: dict[str, Any]) -> str:
    return owner_api.rpc("save_enricher", {"p_values": values})


def test_registry_values_land_on_the_company(
    stack: Stack, owner_api: ApiClient, worker_api: ApiClient, local_stack: respx.MockRouter, tmp_path: Path
) -> None:
    enricher_id = save_enricher(
        owner_api,
        {
            "kind": "registry",
            "name": "Registry",
            "writes": ["legal_name", "ceo_name", "employees"],
            "config": PACK_CONFIG,
        },
    )
    sql(stack, "delete from core.registry_cache where country = 'HU' and id_value in ('07-09-015197', '14464267-2-07')")
    company_id = owner_api.rpc(
        "upsert_company", {"p_values": {"name": "Astromedic", "country": "HU", "reg_no": "07-09-015197"}}
    )
    assert owner_api.rpc("run_enricher", {"p_enricher_id": enricher_id, "p_company_ids": [company_id]}) == 1
    local_stack.get(f"{PROVIDER_ENVIRONMENT['BESZAMOLO_URL']}/lookup").mock(
        return_value=httpx.Response(200, json=REGISTRY_ANSWER)
    )
    run_one(worker_api, "registry", registry_handler(provider_setup()), tmp_path)
    company = company_row(stack, company_id)
    assert company["legal_name"] == REGISTRY_ANSWER["CompanyName"]
    assert (company["attributes"]["ceo_name"], company["attributes"]["employees"]) == ("Kovács Béla", 6)
    cached = sql(
        stack,
        "select provider, id_kind, data from core.registry_cache where id_value in ('07-09-015197', '14464267-2-07')",
    )
    assert [(row["provider"], row["id_kind"], row["data"]) for row in cached] == [
        ("hu_beszamolo", "reg", REGISTRY_ANSWER)
    ]


def test_ai_values_land_on_the_company(
    stack: Stack, owner_api: ApiClient, worker_api: ApiClient, local_stack: respx.MockRouter, tmp_path: Path
) -> None:
    enricher_id = save_enricher(
        owner_api,
        {
            "kind": "ai_prompt",
            "name": "Qualifier",
            "writes": ["is_serious", "profile"],
            "config": {
                "provider": "openai_compatible_llm",
                "model": "claude-4-6-sonnet",
                "inputs": ["name"],
                "system_prompt": "Qualify.",
                "user_template": "Company: {{name}}",
                "response_schema": {"type": "object", "properties": {"is_serious": {"type": "boolean"}}},
            },
        },
    )
    company_id = owner_api.rpc("upsert_company", {"p_values": {"name": "Csempe Center"}})
    owner_api.rpc("run_enricher", {"p_enricher_id": enricher_id, "p_company_ids": [company_id]})
    content = '{"is_serious": true, "profile": "tile webshop"}'
    local_stack.post(f"{PROVIDER_ENVIRONMENT['LLM_BASE_URL']}/chat/completions").mock(
        return_value=httpx.Response(200, json={"choices": [{"message": {"role": "assistant", "content": content}}]})
    )
    run_one(worker_api, "enrich", enrich_handler(provider_setup()), tmp_path)
    attributes = company_row(stack, company_id)["attributes"]
    assert (attributes["is_serious"], attributes["profile"]) == (True, "tile webshop")


def outreach_campaign(owner_api: ApiClient, stack: Stack, workspace: Workspace) -> dict[str, str]:
    pipeline_id = owner_api.rpc(
        "save_pipeline",
        {
            "p_values": {
                "name": f"Outreach {uuid.uuid4().hex[:6]}",
                "kind": "outreach",
                "stages": [{"key": "new"}, {"key": "contacted"}, {"key": "replied"}],
            }
        },
    )
    mailbox = f"outreach-{uuid.uuid4().hex[:8]}@agency.example"
    account_id = owner_api.rpc("save_mail_account", {"p_provider": "gmail", "p_login_email": mailbox})
    sender_id = owner_api.rpc(
        "save_sender_identity",
        {"p_values": {"mail_account_id": account_id, "email": mailbox, "display_name": "Csaba"}},
    )
    campaign_id = owner_api.rpc(
        "create_campaign",
        {
            "p_values": {
                "name": f"Campaign {uuid.uuid4().hex[:6]}",
                "pipeline_id": pipeline_id,
                "sender_identity_id": sender_id,
                "settings": {"stage_on_sent": "contacted", "stage_on_reply": "replied"},
            }
        },
    )
    sql(
        stack,
        "update core.mail_accounts set secret_ref = private.put_secret("
        "private.secret_name(%(ws)s, 'mailbox', %(account)s::text), %(token)s) where id = %(account)s",
        {"ws": workspace.id, "account": account_id, "token": STORED_TOKEN},
    )
    return {
        "campaign": campaign_id,
        "account": account_id,
        "sender": sender_id,
        "email": mailbox,
        "contact": f"bela-{uuid.uuid4().hex[:8]}@shop.example",
    }


def test_maps_companies_join_the_campaign(
    stack: Stack,
    owner_api: ApiClient,
    worker_api: ApiClient,
    workspace: Workspace,
    local_stack: respx.MockRouter,
    tmp_path: Path,
) -> None:
    save_enricher(owner_api, {"kind": "maps", "name": "Maps", "config": {"provider": "serpapi_maps", "country": "HU"}})
    campaign_id = outreach_campaign(owner_api, stack, workspace)["campaign"]
    owner_api.rpc(
        "maps_search", {"p_query": "építőanyag", "p_location": "@47.64,19.02,13z", "p_campaign_id": campaign_id}
    )
    local_stack.get("https://serpapi.com/search.json").mock(return_value=page([place(1), place(2)], has_next=False))
    run_one(worker_api, "enrich", enrich_handler(provider_setup()), tmp_path)
    rows = sql(
        stack,
        "select c.name, c.phone, c.country, c.source, array_agg(p.kind order by p.kind) as kinds "
        "from core.enrollments e join core.companies c on c.id = e.company_id "
        "join core.presences p on p.company_id = c.id where e.campaign_id = %(campaign)s "
        "group by c.id order by c.name",
        {"campaign": campaign_id},
    )
    assert [(row["name"], row["phone"], row["country"], row["kinds"]) for row in rows] == [
        ("Építőanyag Kereskedés 1", "+3612345678", "HU", ["domain", "maps"]),
        ("Építőanyag Kereskedés 2", "+3612345678", "HU", ["domain", "maps"]),
    ]
    assert {row["source"] for row in rows} == {"maps search"}


def drafted_message(owner_api: ApiClient, campaign_id: str, contact_email: str) -> tuple[str, str]:
    first = owner_api.rpc(
        "save_template",
        {"p_values": {"key": f"t-{uuid.uuid4().hex[:6]}", "subject": "Szia", "body": "Szia {{full_name}}!"}},
    )
    second = owner_api.rpc(
        "save_template",
        {"p_values": {"key": f"f-{uuid.uuid4().hex[:6]}", "subject": "Újra", "body": "Ismét {{full_name}}"}},
    )
    owner_api.rpc(
        "save_sequence_steps",
        {
            "p_campaign_id": campaign_id,
            "p_steps": [
                {"channel": "email", "template_id": first},
                {"channel": "email", "delay_days": 5, "template_id": second},
            ],
        },
    )
    company_id = owner_api.rpc("upsert_company", {"p_values": {"name": "Béla Shop"}})
    [enrollment] = owner_api.rpc("enroll", {"p_campaign_id": campaign_id, "p_company_ids": [company_id]})
    owner_api.rpc("pick_contact", {"p_company_id": company_id, "p_email": contact_email, "p_name": "Béla"})
    message_id = owner_api.rpc("draft_message", {"p_enrollment_id": enrollment})
    return message_id, enrollment


def send_message(
    owner_api: ApiClient, worker_api: ApiClient, router: respx.MockRouter, mailbox: dict[str, str], tmp_path: Path
) -> tuple[str, str]:
    message_id, enrollment_id = drafted_message(owner_api, mailbox["campaign"], mailbox["contact"])
    owner_api.rpc("send_now", {"p_message_id": message_id})
    mock_login(router, email=mailbox["email"])
    router.get(f"{API}/messages", params={"q": f"in:sent rfc822msgid:{message_id}@agency.example"}).mock(
        return_value=httpx.Response(200, json={"resultSizeEstimate": 0})
    )
    router.get(f"{API}/messages", params={"maxResults": str(SENT_CANDIDATES_LIMIT)}).mock(
        return_value=httpx.Response(200, json={"resultSizeEstimate": 0})
    )
    router.post(f"{API}/messages/send").mock(
        return_value=httpx.Response(200, json={"id": "m-out", "threadId": "t-out"})
    )
    router.get(f"{API}/messages/m-out").mock(return_value=metadata_response("m-out"))
    run_one(worker_api, "send", send_handler(provider_setup()), tmp_path)
    return message_id, enrollment_id


def test_send_records_the_message_as_sent(
    stack: Stack,
    owner_api: ApiClient,
    worker_api: ApiClient,
    workspace: Workspace,
    local_stack: respx.MockRouter,
    tmp_path: Path,
) -> None:
    mailbox = outreach_campaign(owner_api, stack, workspace)
    message_id, enrollment_id = send_message(owner_api, worker_api, local_stack, mailbox, tmp_path)
    [message] = sql(stack, "select * from core.messages where id = %(id)s", {"id": message_id})
    assert (message["status"], message["provider_message_id"], message["thread_id"]) == ("sent", "m-out", "t-out")
    assert message["rfc822_message_id"] == f"<{message_id}@agency.example>"
    [enrollment] = sql(stack, "select next_action_at from core.enrollments where id = %(id)s", {"id": enrollment_id})
    assert enrollment["next_action_at"] is not None


def test_synced_reply_stops_the_sequence_once(
    stack: Stack,
    owner_api: ApiClient,
    worker_api: ApiClient,
    workspace: Workspace,
    local_stack: respx.MockRouter,
    tmp_path: Path,
) -> None:
    mailbox = outreach_campaign(owner_api, stack, workspace)
    _, enrollment_id = send_message(owner_api, worker_api, local_stack, mailbox, tmp_path / "send")
    reply = gmail_message(
        "m-reply", f"Béla <{mailbox['contact']}>", mailbox["email"], "Re: Szia", "Köszönöm, érdekel!", thread_id="t-out"
    )
    local_stack.get(f"{API}/messages").mock(
        return_value=httpx.Response(200, json={"messages": [{"id": "m-reply", "threadId": "t-out"}]})
    )
    local_stack.get(f"{API}/history").mock(
        return_value=httpx.Response(
            200, json={"history": [{"messagesAdded": [{"message": {"id": "m-reply"}}]}], "historyId": "905040"}
        )
    )
    local_stack.get(f"{API}/messages/m-reply").mock(return_value=httpx.Response(200, json=reply))
    for attempt in range(2):
        queue_sync(stack, workspace, mailbox["account"])
        run_one(worker_api, "sync", sync_handler(provider_setup()), tmp_path / f"sync-{attempt}")
    replies = sql(
        stack,
        "select enrollment_id, body from core.messages where direction = 'in' and provider_message_id = 'm-reply' "
        "and sender_identity_id = %(sender)s",
        {"sender": mailbox["sender"]},
    )
    assert [(str(row["enrollment_id"]), row["body"]) for row in replies] == [(enrollment_id, "Köszönöm, érdekel!")]
    [enrollment] = sql(stack, "select next_action_at from core.enrollments where id = %(id)s", {"id": enrollment_id})
    assert enrollment["next_action_at"] is None
    [account] = sql(stack, "select sync_cursor from core.mail_accounts where id = %(id)s", {"id": mailbox["account"]})
    assert account["sync_cursor"] == "905040"


def queue_sync(stack: Stack, workspace: Workspace, account_id: str) -> None:
    sql(
        stack,
        "select private.enqueue_job(%(ws)s, 'sync', %(key)s, "
        "p_payload => jsonb_build_object('mail_account_id', %(account)s::uuid))",
        {"ws": workspace.id, "key": f"sync-test-{uuid.uuid4().hex}", "account": account_id},
    )


def test_a_draft_sent_from_gmail_is_recorded_as_sent_by_sync(
    stack: Stack,
    owner_api: ApiClient,
    worker_api: ApiClient,
    workspace: Workspace,
    local_stack: respx.MockRouter,
    tmp_path: Path,
) -> None:
    mailbox = outreach_campaign(owner_api, stack, workspace)
    message_id, _ = drafted_message(owner_api, mailbox["campaign"], mailbox["contact"])
    owner_api.rpc("approve_message", {"p_message_id": message_id})
    mock_login(local_stack, email=mailbox["email"])
    local_stack.get(f"{API}/drafts").mock(return_value=httpx.Response(200, json={"resultSizeEstimate": 0}))
    local_stack.post(f"{API}/drafts").mock(
        return_value=httpx.Response(200, json={"id": "r-d1", "message": {"id": "m-d1", "threadId": "t-d1"}})
    )
    run_one(worker_api, "send", send_handler(provider_setup()), tmp_path / "draft")
    our_id = f"<{message_id}@agency.example>"
    [drafted] = sql(stack, "select * from core.messages where id = %(id)s", {"id": message_id})
    assert (drafted["status"], drafted["provider_draft_id"], drafted["rfc822_message_id"]) == (
        "approved",
        "r-d1",
        our_id,
    )
    sent_from_gmail = gmail_message(
        "m-d1-sent",
        mailbox["email"],
        mailbox["contact"],
        "Szia",
        "Szia Béla!",
        thread_id="t-d1",
        labels=("SENT",),
        rfc822_message_id=our_id,
    )
    local_stack.get(f"{API}/messages").mock(
        return_value=httpx.Response(200, json={"messages": [{"id": "m-d1-sent", "threadId": "t-d1"}]})
    )
    local_stack.get(f"{API}/messages/m-d1-sent").mock(return_value=httpx.Response(200, json=sent_from_gmail))
    queue_sync(stack, workspace, mailbox["account"])
    run_one(worker_api, "sync", sync_handler(provider_setup()), tmp_path / "sync")
    [sent] = sql(stack, "select * from core.messages where id = %(id)s", {"id": message_id})
    assert (sent["status"], sent["provider_message_id"], sent["thread_id"]) == ("sent", "m-d1-sent", "t-d1")
