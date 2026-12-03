from __future__ import annotations

import base64
import hashlib
import hmac
import subprocess
import uuid
from collections.abc import Iterator
from pathlib import Path

import pytest

from intel_framework import load_pages, write_pages
from outreach_worker.client import CRAWL_BUCKET, ApiClient
from outreach_worker.kinds.backfill import backfill
from outreach_worker.kinds.crawl import CrawlHandler
from outreach_worker.kinds.purge import purge
from outreach_worker.kinds.webhook import WebhookHandler
from tests.kind_fakes import HOOK_HOST, ReceivedHook, running_hook_server, self_signed_certificate
from tests.stack import (
    V2_DIR,
    Stack,
    Workspace,
    build_worker,
    delete_workspace_objects,
    job_row,
    sql,
    throwaway_workspace,
    workspace_objects,
)
from tests.support import ALLOW_LOCAL, PUBLIC_IP, fixed, fixture_crawl, pack_config
from tests.worker_fakes import RunningWorker, wait_until

pytestmark = pytest.mark.integration

FINISHED = ("done", "failed", "dead")
STANDARD_KEY = b"integration-signing-key"


@pytest.fixture(scope="module")
def workspace(stack: Stack) -> Iterator[Workspace]:
    with throwaway_workspace(stack) as created:
        subprocess.run(
            [str(V2_DIR / "packs" / "install.sh"), "hu-webshop", str(created.id), created.owner.user_id],
            cwd=V2_DIR,
            check=True,
            capture_output=True,
        )
        yield created


@pytest.fixture(scope="module")
def owner_api(workspace: Workspace) -> Iterator[ApiClient]:
    client = workspace.client(workspace.owner)
    yield client
    client.close()


@pytest.fixture(scope="module")
def worker_api(workspace: Workspace) -> Iterator[ApiClient]:
    client = workspace.client(workspace.worker)
    yield client
    client.close()


@pytest.fixture(autouse=True)
def empty_workspace(stack: Stack, workspace: Workspace) -> Iterator[None]:
    yield
    sql(stack, "delete from core.companies where workspace_id = %(id)s", {"id": workspace.id})
    sql(stack, "delete from core.jobs where workspace_id = %(id)s", {"id": workspace.id})
    with stack.admin() as admin:
        delete_workspace_objects(admin, workspace.id)


def add_company(owner_api: ApiClient, domain: str) -> uuid.UUID:
    return owner_api.rpc(
        "upsert_company",
        {"p_values": {"name": domain}, "p_presences": [{"kind": "domain", "url": f"https://{domain}"}]},
    )


def queued_crawl(owner_api: ApiClient, stack: Stack, company_id: uuid.UUID) -> uuid.UUID:
    assert owner_api.rpc("queue_crawl", {"p_company_ids": [company_id]}) == 1
    [row] = sql(stack, "select id from core.jobs where company_id = %(id)s and kind = 'crawl'", {"id": company_id})
    return row["id"]


def jobs_of_kind(stack: Stack, workspace: Workspace, kind: str) -> list[dict]:
    return sql(
        stack,
        "select * from core.jobs where workspace_id = %(ws)s and kind = %(kind)s order by created_at",
        {"ws": workspace.id, "kind": kind},
    )


def all_finished(stack: Stack, workspace: Workspace, kind: str) -> bool:
    jobs = jobs_of_kind(stack, workspace, kind)
    return bool(jobs) and all(job["status"] in FINISHED for job in jobs)


def company_row(stack: Stack, company_id: uuid.UUID) -> dict:
    return sql(stack, "select * from core.companies where id = %(id)s", {"id": company_id})[0]


def stored_crawl_run(
    owner_api: ApiClient, worker_api: ApiClient, stack: Stack, workspace: Workspace, tmp_path: Path, domain: str
) -> tuple[uuid.UUID, list[str]]:
    company_id = add_company(owner_api, domain)
    queued_crawl(owner_api, stack, company_id)
    holder = f"setup:{uuid.uuid4().hex[:8]}"
    [job] = worker_api.claim_jobs(["crawl"], 1, holder, 60)
    folder = f"{workspace.id}/{job.id}"
    pages = tmp_path / f"{domain}.jsonl.gz"
    write_pages(fixture_crawl(pack_config()), pages)
    shot = tmp_path / f"{domain}.jpg"
    shot.write_bytes(b"\xff\xd8jpeg")
    worker_api.upload(CRAWL_BUCKET, f"{folder}/pages.jsonl.gz", pages, "application/gzip")
    worker_api.upload(CRAWL_BUCKET, f"{folder}/home.jpg", shot, "image/jpeg")
    values = {
        "status": "done",
        "raw_path": f"{folder}/pages.jsonl.gz",
        "raw_bytes": pages.stat().st_size,
        "screenshots": [
            {"url": f"https://{domain}/", "kind": "home", "path": f"{folder}/home.jpg", "w": 1280, "h": 800}
        ],
        "started_at": "2026-12-03T10:00:00+00:00",
        "finished_at": "2026-12-03T10:01:00+00:00",
    }
    worker_api.rpc("save_crawl_run", {"p_job_id": str(job.id), "p_worker": holder, "p_values": values})
    worker_api.complete_job(job.id, holder, {})
    return company_id, [f"{folder}/pages.jsonl.gz", f"{folder}/home.jpg"]


def test_a_real_crawl_job_saves_its_run_files_and_pack_facts(stack, workspace, owner_api, shop_site, tmp_path):
    company_id = add_company(owner_api, "mintabutor.hu")
    job_id = queued_crawl(owner_api, stack, company_id)
    sql(
        stack, "update core.presences set url = %(url)s where company_id = %(id)s", {"url": shop_site, "id": company_id}
    )

    worker = build_worker(workspace, tmp_path, {"crawl": CrawlHandler(workspace.id, ALLOW_LOCAL)}, {"crawl": 1}, "e2e")
    with RunningWorker(worker):
        wait_until(lambda: job_row(stack, job_id)["status"] in FINISHED, timeout=180, interval=0.5)

    job = job_row(stack, job_id)
    assert (job["status"], job["last_error"]) == ("done", None)
    [run] = sql(stack, "select * from core.crawl_runs where job_id = %(id)s", {"id": job_id})
    folder = f"{workspace.id}/{job_id}"
    assert job["result"]["crawl_run_id"] == str(run["id"])
    assert job["result"]["status"] == "done"
    assert (run["status"], run["raw_path"]) == ("done", f"{folder}/pages.jsonl.gz")
    assert sorted((shot["kind"], shot["path"], shot["w"], shot["h"]) for shot in run["screenshots"]) == [
        ("home", f"{folder}/home.jpg", 1280, 800),
        ("product", f"{folder}/product.jpg", 1280, 800),
    ]
    assert run["signals"]["has_webshop_cart"] is True

    company = company_row(stack, company_id)
    assert (company["tax_no"], company["reg_no"], company["legal_name"]) == (
        "12345676-2-42",
        "01-09-123456",
        "Minta Kereskedelmi Kft.",
    )
    assert company["attributes"]["webshop_engine"] == "shoprenter"
    assert company["attributes"]["has_webshop_cart"] is True

    with stack.admin() as admin:
        assert sorted(workspace_objects(admin, workspace.id)) == sorted(
            [f"{folder}/home.jpg", f"{folder}/pages.jsonl.gz", f"{folder}/product.jpg"]
        )
    (tmp_path / "copy.gz").write_bytes(owner_api.download(CRAWL_BUCKET, run["raw_path"]))
    assert len(load_pages(tmp_path / "copy.gz").pages) == run["stats"]["pages"] == job["result"]["pages"]


def test_a_backfill_job_writes_the_new_signal_from_the_stored_pages(stack, workspace, owner_api, worker_api, tmp_path):
    company_id, _ = stored_crawl_run(owner_api, worker_api, stack, workspace, tmp_path, "backfill.example")
    signal_id = owner_api.rpc(
        "save_signal",
        {
            "p_values": {
                "name": "mentions_minta",
                "field_key": "mentions_minta",
                "label": "Mentions Minta",
                "kind": "contains",
                "value": "Minta Kereskedelmi",
                "target": "text",
            }
        },
    )
    assert owner_api.rpc("backfill_signal", {"p_signal_id": signal_id}) == 1

    with RunningWorker(build_worker(workspace, tmp_path, {"backfill": backfill}, {"backfill": 1}, "backfiller")):
        wait_until(lambda: all_finished(stack, workspace, "backfill"), timeout=20)

    [job] = jobs_of_kind(stack, workspace, "backfill")
    assert (job["status"], job["result"]) == ("done", {"matched": True})
    assert company_row(stack, company_id)["attributes"]["mentions_minta"] is True


def test_erasing_a_company_purges_exactly_its_crawl_files(stack, workspace, owner_api, worker_api, tmp_path):
    erased_id, erased_files = stored_crawl_run(owner_api, worker_api, stack, workspace, tmp_path, "erased.example")
    _, kept_files = stored_crawl_run(owner_api, worker_api, stack, workspace, tmp_path, "kept.example")
    assert worker_api.delete(CRAWL_BUCKET, kept_files) == []

    owner_api.rpc("erase_company", {"p_company_id": erased_id})
    [queued] = jobs_of_kind(stack, workspace, "purge")
    assert sorted(queued["payload"]["objects"]) == sorted(erased_files)

    with RunningWorker(build_worker(workspace, tmp_path, {"purge": purge}, {"purge": 1}, "purger")):
        wait_until(lambda: all_finished(stack, workspace, "purge"), timeout=20)

    [job] = jobs_of_kind(stack, workspace, "purge")
    assert (job["status"], job["result"]) == ("done", {"deleted": 2})
    with stack.admin() as admin:
        assert sorted(workspace_objects(admin, workspace.id)) == sorted(kept_files)


def test_a_manual_webhook_is_delivered_signed_through_the_guard(
    stack, workspace, owner_api, fake_dns, tmp_path_factory, tmp_path
):
    certificate = self_signed_certificate(tmp_path_factory.mktemp("tls"), HOOK_HOST)
    fake_dns({HOOK_HOST: fixed(PUBLIC_IP)})
    received: list[ReceivedHook] = []
    secret = "whsec_" + base64.b64encode(STANDARD_KEY).decode()
    with running_hook_server(certificate, {}, received) as port:
        secret_ref = owner_api.rpc("store_secret", {"p_kind": "webhook", "p_key": "n8n", "p_value": secret})
        webhook_id = owner_api.rpc(
            "save_webhook",
            {"p_values": {"event": "manual", "url": f"https://{HOOK_HOST}:{port}/in", "secret_ref": secret_ref}},
        )
        company_id = add_company(owner_api, "hooked.example")
        job_id = owner_api.rpc("trigger_webhook", {"p_webhook_id": webhook_id, "p_subject": {"company_id": company_id}})

        handler = WebhookHandler(tls=certificate.client_context(), timeout_seconds=5)
        with RunningWorker(build_worker(workspace, tmp_path, {"webhook": handler}, {"webhook": 1}, "hooker")):
            wait_until(lambda: job_row(stack, job_id)["status"] in FINISHED, timeout=20)

    job = job_row(stack, job_id)
    assert (job["status"], job["result"]) == ("done", {"status": 200})
    [hook] = received
    assert hook.json() == job["payload"]
    assert hook.headers["webhook-id"] == str(job_id)
    signed = f"{job_id}.{hook.headers['webhook-timestamp']}.".encode() + hook.body
    digest = base64.b64encode(hmac.new(STANDARD_KEY, signed, hashlib.sha256).digest()).decode()
    assert hook.headers["webhook-signature"] == f"v1,{digest}"
    assert secret not in str(hook.headers)
