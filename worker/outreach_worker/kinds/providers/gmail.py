from __future__ import annotations

import json
from typing import TYPE_CHECKING, Any

import httpx
from google.auth import exceptions as google_errors
from google.oauth2.credentials import Credentials

from ...handlers import JobControl, JobFailure
from ...models import ContractModel, Job
from ..job_context import context_part
from ..secrets import read_required_secret
from .google_transport import HttpxRequest
from .http_calls import call, json_object, provider_client, status_failure
from .plugin import ProviderPlugin

if TYPE_CHECKING:
    from ...settings import Settings

NAME = "gmail"
ENVIRONMENT = {"GOOGLE_CLIENT_ID": "google_client_id", "GOOGLE_CLIENT_SECRET": "google_client_secret"}
SERVICE = "gmail"
API_BASE = "https://gmail.googleapis.com/gmail/v1/users/me"
TOKEN_URI = "https://oauth2.googleapis.com/token"
TIMEOUT_SECONDS = 60
REAUTH_REQUIRED = "mailbox_reauth_required"
INVALID_GRANT = "invalid_grant"
RATE_LIMIT_REASONS = frozenset({"rateLimitExceeded", "userRateLimitExceeded"})
SENT_SEARCH = "in:sent"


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
        return JobFailure(f"{SERVICE}_token_refresh_unavailable", retry=True)
    if INVALID_GRANT in str(error.args[0] if error.args else ""):
        return JobFailure(REAUTH_REQUIRED, retry=False)
    return JobFailure(f"{SERVICE}_token_refresh_rejected", retry=False)


def error_reasons(response: httpx.Response) -> set[str]:
    try:
        errors = response.json().get("error", {}).get("errors") or []
    except (ValueError, AttributeError):
        return set()
    return {str(item.get("reason")) for item in errors if isinstance(item, dict)}


def api_failure(response: httpx.Response) -> JobFailure:
    if response.status_code == 401:
        return JobFailure(REAUTH_REQUIRED, retry=False)
    if response.status_code == 403 and error_reasons(response) & RATE_LIMIT_REASONS:
        return JobFailure(f"{SERVICE}_unavailable: rate limited", retry=True)
    return status_failure(SERVICE, response.status_code)


def rfc822_search(rfc822_message_id: str) -> str:
    return f"rfc822msgid:{rfc822_message_id.strip('<>')}"


class Mailbox:
    def __init__(self, client: httpx.Client, access_token: str) -> None:
        self._client = client
        self._headers = {"Authorization": f"Bearer {access_token}"}
        self.profile: dict[str, Any] = {}

    def request(self, method: str, path: str, **options: Any) -> dict[str, Any]:
        response = call(self._client, SERVICE, method, f"{API_BASE}/{path}", headers=self._headers, **options)
        if response.status_code == 404:
            raise GmailNotFound(path)
        if not response.is_success:
            raise api_failure(response)
        return json_object(response, SERVICE)

    def verified(self, login_email: str) -> Mailbox:
        self.profile = self.request("GET", "profile")
        if str(self.profile.get("emailAddress") or "").lower() != login_email.lower():
            raise JobFailure("mailbox_account_mismatch", retry=False)
        return self

    def sent_message_id(self, rfc822_message_id: str) -> str | None:
        query = f"{rfc822_search(rfc822_message_id)} {SENT_SEARCH}"
        found = self.request("GET", "messages", params={"q": query}).get("messages") or []
        return found[0].get("id") if found else None

    def existing_draft(self, rfc822_message_id: str) -> dict[str, Any] | None:
        found = self.request("GET", "drafts", params={"q": rfc822_search(rfc822_message_id)}).get("drafts") or []
        return found[0] if found else None


class GmailAccess:
    def __init__(self, client_id: str, client_secret: str, client: httpx.Client) -> None:
        self._client_id = client_id
        self._client_secret = client_secret
        self._client = client

    @classmethod
    def from_settings(cls, settings: Settings) -> GmailAccess:
        secret = settings.google_client_secret.get_secret_value()
        return cls(settings.google_client_id, secret, provider_client(TIMEOUT_SECONDS))

    def open(self, account: MailAccount, control: JobControl) -> Mailbox:
        refresh_token = stored_refresh_token(read_required_secret(control, account.secret_ref, "mailbox_token"))
        control.mask(refresh_token)
        access_token = self._access_token(refresh_token)
        control.mask(access_token)
        return Mailbox(self._client, access_token).verified(account.login_email)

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
            raise JobFailure(f"{SERVICE}_unreachable: {error}", retry=True) from None
        if not credentials.token:
            raise JobFailure(f"{SERVICE}_token_refresh_rejected", retry=False)
        return credentials.token


PLUGIN = ProviderPlugin(NAME, None, ENVIRONMENT, GmailAccess.from_settings)
