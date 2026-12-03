from __future__ import annotations

import json
import secrets
import subprocess
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx
import psycopg
from psycopg.rows import dict_row

from outreach_worker.backoff import Backoff
from outreach_worker.client import CRAWL_BUCKET, ApiClient
from outreach_worker.handlers import HandlerRegistry
from outreach_worker.lease import LeaseTiming
from outreach_worker.loop import LoopConfig, Worker
from outreach_worker.redaction import Redactor
from outreach_worker.settings import MIN_LEASE_SECONDS, load_settings

V2_DIR = Path(__file__).resolve().parents[2]
LEASE_SECONDS = MIN_LEASE_SECONDS
RENEW_SECONDS = 0.5
STACK_DOWN = "the local Supabase stack is not running; start it with: cd v2 && npx supabase start"


class StackUnavailable(Exception):
    pass


@dataclass(frozen=True)
class Stack:
    api_url: str
    publishable_key: str
    service_key: str
    db_url: str

    def admin(self) -> httpx.Client:
        headers = {"apikey": self.service_key, "Authorization": f"Bearer {self.service_key}"}
        return httpx.Client(base_url=self.api_url, headers=headers, timeout=30, trust_env=False)


@dataclass(frozen=True)
class Login:
    user_id: str
    email: str
    password: str


@dataclass(frozen=True)
class Workspace:
    stack: Stack
    id: uuid.UUID
    owner: Login
    worker: Login

    def client(self, login: Login) -> ApiClient:
        environment = self.worker_environment(WORKER_EMAIL=login.email, WORKER_PASSWORD=login.password)
        return ApiClient.from_settings(load_settings(environment | {"WORKER_KINDS": "crawl"}), Redactor())

    def worker_environment(self, **overrides: str) -> dict[str, str]:
        values = {
            "SUPABASE_URL": self.stack.api_url,
            "SUPABASE_PUBLISHABLE_KEY": self.stack.publishable_key,
            "WORKER_EMAIL": self.worker.email,
            "WORKER_PASSWORD": self.worker.password,
            "WORKSPACE_ID": str(self.id),
        }
        return values | overrides


def read_stack() -> Stack:
    try:
        completed = subprocess.run(
            ["npx", "supabase", "status", "-o", "json"], cwd=V2_DIR, capture_output=True, text=True, timeout=120
        )
        status = json.loads(completed.stdout)
        stack = Stack(status["API_URL"], status["PUBLISHABLE_KEY"], status["SERVICE_ROLE_KEY"], status["DB_URL"])
    except (OSError, subprocess.TimeoutExpired, ValueError, KeyError):
        raise StackUnavailable(STACK_DOWN) from None
    try:
        httpx.get(f"{stack.api_url}/auth/v1/health", headers={"apikey": stack.publishable_key}, timeout=5)
    except httpx.TransportError:
        raise StackUnavailable(STACK_DOWN) from None
    return stack


def sql(stack: Stack, query: str, params: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    with psycopg.connect(stack.db_url, autocommit=True, row_factory=dict_row) as connection:
        cursor = connection.execute(query, params or {})
        return cursor.fetchall() if cursor.description else []


def create_login(admin: httpx.Client, role: str) -> Login:
    email = f"{role}-{uuid.uuid4().hex[:12]}@example.test"
    password = secrets.token_urlsafe(24)
    response = admin.post("/auth/v1/admin/users", json={"email": email, "password": password, "email_confirm": True})
    response.raise_for_status()
    return Login(response.json()["id"], email, password)


def delete_login(admin: httpx.Client, login: Login) -> None:
    admin.delete(f"/auth/v1/admin/users/{login.user_id}")


def workspace_objects(admin: httpx.Client, workspace_id: uuid.UUID) -> list[str]:
    names: list[str] = []
    folders = admin.post(f"/storage/v1/object/list/{CRAWL_BUCKET}", json={"prefix": f"{workspace_id}/", "limit": 1000})
    for folder in folders.json():
        prefix = f"{workspace_id}/{folder['name']}"
        files = admin.post(f"/storage/v1/object/list/{CRAWL_BUCKET}", json={"prefix": f"{prefix}/", "limit": 1000})
        names.extend(f"{prefix}/{item['name']}" for item in files.json())
    return names


def delete_workspace_objects(admin: httpx.Client, workspace_id: uuid.UUID) -> None:
    names = workspace_objects(admin, workspace_id)
    if names:
        admin.request("DELETE", f"/storage/v1/object/{CRAWL_BUCKET}", json={"prefixes": names}).raise_for_status()


@contextmanager
def throwaway_workspace(stack: Stack) -> Iterator[Workspace]:
    with stack.admin() as admin:
        owner = create_login(admin, "owner")
        worker = create_login(admin, "worker")
        workspace_id = uuid.uuid4()
        try:
            sql(
                stack,
                "insert into core.workspaces (id, name) values (%(id)s, 'Worker loop test')",
                {"id": workspace_id},
            )
            sql(
                stack,
                "insert into core.members (workspace_id, user_id, role) "
                "values (%(id)s, %(owner)s, 'owner'), (%(id)s, %(worker)s, 'worker')",
                {"id": workspace_id, "owner": owner.user_id, "worker": worker.user_id},
            )
            yield Workspace(stack, workspace_id, owner, worker)
        finally:
            delete_workspace_objects(admin, workspace_id)
            sql(stack, "delete from core.workspaces where id = %(id)s", {"id": workspace_id})
            delete_login(admin, owner)
            delete_login(admin, worker)


def job_row(stack: Stack, job_id: uuid.UUID) -> dict[str, Any]:
    return sql(stack, "select * from core.jobs where id = %(id)s", {"id": job_id})[0]


def build_worker(workspace: Workspace, tmp_path: Path, handlers: dict, limits: dict, name: str) -> Worker:
    config = LoopConfig(
        worker=name,
        limits=limits,
        timing=LeaseTiming(LEASE_SECONDS, RENEW_SECONDS, RENEW_SECONDS / 2),
        poll_seconds=0.2,
        shutdown_grace_seconds=2,
        work_root=tmp_path,
        claim_backoff=Backoff(0.2, 1),
        report_backoff=Backoff(0.2, 1),
    )
    api = workspace.client(workspace.worker)
    return Worker(api, api, HandlerRegistry(handlers), config)


def company_row(stack: Stack, company_id: uuid.UUID | str) -> dict[str, Any]:
    return sql(stack, "select * from core.companies where id = %(id)s", {"id": company_id})[0]
