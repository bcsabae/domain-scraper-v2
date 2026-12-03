from __future__ import annotations

import json
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any

import httpx
from google.auth import exceptions as google_errors
from google.oauth2.credentials import Credentials
from pydantic import Field, SecretStr, field_validator

from ...handlers import JobControl, JobFailure
from ...models import ContractModel, Job
from ..job_context import context_part
from ..secrets import read_required_secret
from .google_transport import HttpxRequest
from .http_calls import call, json_object, provider_client, status_failure, unreachable
from .plugin import ProviderPlugin, ProviderSettings

NAME = "gmail"
ENVIRONMENT = {"GOOGLE_CLIENT_ID": "client_id", "GOOGLE_CLIENT_SECRET": "client_secret"}
API_BASE = "https://gmail.googleapis.com/gmail/v1/users/me"
TOKEN_URI = "https://oauth2.googleapis.com/token"
TIMEOUT_SECONDS = 60
REAUTH_REQUIRED = "mailbox_reauth_required"
INVALID_GRANT = "invalid_grant"
RATE_LIMIT_REASONS = frozenset({"rateLimitExceeded", "userRateLimitExceeded"})
SENT_SEARCH = "in:sent"
HISTORY_TYPE = "messageAdded"


class GoogleSettings(ProviderSettings):
    client_id: str
    client_secret: SecretStr


class MailAccount(ContractModel):
    id: str
    provider: str
    login_email: str
    secret_ref: str | None = None
    sync_cursor: str | None = None


class GmailNotFound(Exception):
    pass


def mail_account_of(job: Job) -> MailAccount:
    account = context_part(job, "mail_account", MailAccount, "mail_account")
    if account.provider != NAME:
        raise JobFailure(f"unsupported_mail_provider: {account.provider}", retry=False)
    if not account.secret_ref:
        raise JobFailure("mailbox_not_connected", retry=False)
    return account


def stored_refresh_token(token_json: str) -> str:
    try:
        token = json.loads(token_json)
    except ValueError:
        raise JobFailure(REAUTH_REQUIRED, retry=False) from None
    refresh_token = token.get("refresh_token") if isinstance(token, dict) else None
    if not isinstance(refresh_token, str) or not refresh_token:
        raise JobFailure(REAUTH_REQUIRED, retry=False)
    return refresh_token


def refresh_failure(error: google_errors.RefreshError) -> JobFailure:
    if error.retryable:
        return JobFailure(f"{NAME}_token_refresh_unavailable", retry=True)
    if INVALID_GRANT in str(error.args[0] if error.args else ""):
        return JobFailure(REAUTH_REQUIRED, retry=False)
    return JobFailure(f"{NAME}_token_refresh_rejected", retry=False)


def error_reasons(response: httpx.Response) -> set[str]:
    try:
        errors = response.json().get("error", {}).get("errors") or []
    except (ValueError, AttributeError):
        return set()
    return {str(item.get("reason")) for item in errors if isinstance(item, dict)}


def api_failure(response: httpx.Response) -> JobFailure:
    if response.status_code == httpx.codes.UNAUTHORIZED:
        return JobFailure(REAUTH_REQUIRED, retry=False)
    if response.status_code == httpx.codes.FORBIDDEN and error_reasons(response) & RATE_LIMIT_REASONS:
        return JobFailure(f"{NAME}_unavailable: rate limited", retry=True)
    return status_failure(NAME, response.status_code)


def rfc822_search(rfc822_message_id: str) -> str:
    return f"rfc822msgid:{rfc822_message_id.strip('<>')}"


class MailboxProfile(ContractModel):
    email_address: str = Field(default="", alias="emailAddress")
    history_id: str | None = Field(default=None, alias="historyId")

    @field_validator("history_id", mode="before")
    @classmethod
    def _history_text(cls, value: object) -> object:
        return None if value in (None, "") else str(value)


class Mailbox:
    def __init__(self, client: httpx.Client, access_token: str) -> None:
        self._client = client
        self._headers = {"Authorization": f"Bearer {access_token}"}

    def verified(self, login_email: str) -> MailboxProfile:
        profile = MailboxProfile.model_validate(self._request("GET", "profile"))
        if profile.email_address.lower() != login_email.lower():
            raise JobFailure("mailbox_account_mismatch", retry=False)
        return profile

    def message(self, message_id: str, fmt: str, headers: Sequence[str] = ()) -> dict[str, Any] | None:
        params: dict[str, Any] = {"format": fmt}
        if headers:
            params["metadataHeaders"] = list(headers)
        try:
            return self._request("GET", f"messages/{message_id}", params=params)
        except GmailNotFound:
            return None

    def create_draft(self, raw_message: dict[str, Any]) -> dict[str, Any]:
        return self._request("POST", "drafts", json={"message": raw_message})

    def send_draft(self, draft_id: str) -> dict[str, Any] | None:
        try:
            return self._request("POST", "drafts/send", json={"id": draft_id})
        except GmailNotFound:
            return None

    def send(self, raw_message: dict[str, Any]) -> dict[str, Any]:
        return self._request("POST", "messages/send", json=raw_message)

    def history_pages(self, start_history_id: str) -> list[dict[str, Any]] | None:
        try:
            return self._pages("history", {"startHistoryId": start_history_id, "historyTypes": HISTORY_TYPE})
        except GmailNotFound:
            return None

    def message_pages(self, query: str) -> list[dict[str, Any]]:
        return self._pages("messages", {"q": query})

    def sent_search(self, query: str, limit: int | None = None) -> list[dict[str, Any]]:
        params: dict[str, Any] = {"q": f"{SENT_SEARCH} {query}"}
        if limit is not None:
            params["maxResults"] = limit
        return self._request("GET", "messages", params=params).get("messages") or []

    def sent_with_message_id(self, rfc822_message_id: str) -> str | None:
        found = self.sent_search(rfc822_search(rfc822_message_id))
        return found[0].get("id") if found else None

    def sent_to_since(self, recipient: str, since: datetime, limit: int) -> list[dict[str, Any]]:
        return self.sent_search(f"to:{recipient} after:{int(since.timestamp())}", limit)

    def draft_with_message_id(self, rfc822_message_id: str) -> dict[str, Any] | None:
        found = self._request("GET", "drafts", params={"q": rfc822_search(rfc822_message_id)}).get("drafts") or []
        return found[0] if found else None

    def _pages(self, path: str, params: dict[str, Any]) -> list[dict[str, Any]]:
        pages = []
        token = None
        while True:
            page = self._request("GET", path, params=params | ({"pageToken": token} if token else {}))
            pages.append(page)
            token = page.get("nextPageToken")
            if not token:
                return pages

    def _request(self, method: str, path: str, **options: Any) -> dict[str, Any]:
        response = call(self._client, NAME, method, f"{API_BASE}/{path}", headers=self._headers, **options)
        if response.status_code == httpx.codes.NOT_FOUND:
            raise GmailNotFound(path)
        if not response.is_success:
            raise api_failure(response)
        return json_object(response, NAME)


@dataclass(frozen=True)
class OpenedMailbox:
    mailbox: Mailbox
    profile: MailboxProfile


class GmailAccess:
    def __init__(self, client_id: str, client_secret: str, client: httpx.Client) -> None:
        self._client_id = client_id
        self._client_secret = client_secret
        self._client = client

    @classmethod
    def from_settings(cls, settings: GoogleSettings) -> GmailAccess:
        return cls(settings.client_id, settings.client_secret.get_secret_value(), provider_client(TIMEOUT_SECONDS))

    def open(self, account: MailAccount, control: JobControl) -> OpenedMailbox:
        refresh_token = stored_refresh_token(read_required_secret(control, account.secret_ref, "mailbox_token"))
        control.mask(refresh_token)
        access_token = self._access_token(refresh_token)
        control.mask(access_token, slot=f"{NAME}_access:{account.id}")
        mailbox = Mailbox(self._client, access_token)
        return OpenedMailbox(mailbox, mailbox.verified(account.login_email))

    def _access_token(self, refresh_token: str) -> str:
        credentials = Credentials(
            token=None,
            refresh_token=refresh_token,
            token_uri=TOKEN_URI,
            client_id=self._client_id,
            client_secret=self._client_secret,
        )
        try:
            credentials.refresh(HttpxRequest(self._client))
        except google_errors.RefreshError as error:
            raise refresh_failure(error) from None
        except google_errors.TransportError as error:
            raise unreachable(NAME, error) from None
        if not credentials.token:
            raise JobFailure(f"{NAME}_token_refresh_rejected", retry=False)
        return credentials.token


PLUGIN = ProviderPlugin(NAME, None, GoogleSettings, ENVIRONMENT, GmailAccess.from_settings)
