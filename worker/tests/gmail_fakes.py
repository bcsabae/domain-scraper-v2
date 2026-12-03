from __future__ import annotations

import base64
import json
from email import message_from_bytes, policy
from email.message import EmailMessage
from typing import Any

import httpx
import respx

TOKEN_URL = "https://oauth2.googleapis.com/token"
API = "https://gmail.googleapis.com/gmail/v1/users/me"
SECRET_REF = "ws:mailbox:account-1"
REFRESH_TOKEN = "1//0refresh-token/+&="
ACCESS_TOKEN = "ya29.a0fresh-access/+&="
LOGIN_EMAIL = "Csaba@Agency.example"
SENDER_EMAIL = "csaba@agency.example"
STORED_TOKEN = json.dumps(
    {
        "access_token": "ya29.a0stale",
        "refresh_token": REFRESH_TOKEN,
        "expires_in": 3599,
        "scope": "https://www.googleapis.com/auth/gmail.modify",
        "token_type": "Bearer",
    }
)


def mail_account(**overrides: Any) -> dict[str, Any]:
    values = {
        "id": "account-1",
        "provider": "gmail",
        "login_email": LOGIN_EMAIL,
        "secret_ref": SECRET_REF,
        "sync_cursor": None,
    }
    return values | overrides


def token_response() -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "access_token": ACCESS_TOKEN,
            "expires_in": 3599,
            "scope": "https://www.googleapis.com/auth/gmail.modify",
            "token_type": "Bearer",
        },
    )


def profile_response(email: str = SENDER_EMAIL, history_id: str = "905000") -> httpx.Response:
    return httpx.Response(
        200, json={"emailAddress": email, "messagesTotal": 1200, "threadsTotal": 800, "historyId": history_id}
    )


def mock_login(router: respx.MockRouter, email: str = SENDER_EMAIL, history_id: str = "905000") -> respx.Route:
    router.get(f"{API}/profile").mock(return_value=profile_response(email, history_id))
    return router.post(TOKEN_URL).mock(return_value=token_response())


def encoded(text: str) -> str:
    return base64.urlsafe_b64encode(text.encode("utf-8")).decode("ascii").rstrip("=")


def decoded_raw(raw: str) -> EmailMessage:
    return message_from_bytes(base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4)), policy=policy.default)


def gmail_message(
    message_id: str,
    sender: str,
    to: str,
    subject: str,
    body: str,
    internal_date: str = "1764750000000",
    thread_id: str = "thread-1",
    labels: tuple[str, ...] = ("INBOX", "UNREAD"),
    in_reply_to: str | None = None,
    html: bool = False,
    cc: str | None = None,
    rfc822_message_id: str | None = None,
) -> dict[str, Any]:
    headers = [
        {"name": "Delivered-To", "value": SENDER_EMAIL},
        {"name": "From", "value": sender},
        {"name": "To", "value": to},
        {"name": "Subject", "value": subject},
        {"name": "Message-ID", "value": rfc822_message_id or f"<{message_id}@mail.example>"},
        {"name": "Date", "value": "Wed, 3 Dec 2026 10:20:00 +0100"},
    ]
    if cc:
        headers.append({"name": "Cc", "value": cc})
    if in_reply_to:
        headers += [{"name": "In-Reply-To", "value": in_reply_to}, {"name": "References", "value": in_reply_to}]
    plain = {
        "partId": "0",
        "mimeType": "text/plain",
        "filename": "",
        "headers": [{"name": "Content-Type", "value": 'text/plain; charset="UTF-8"'}],
        "body": {"size": len(body), "data": encoded(body)},
    }
    rich = {
        "partId": "1",
        "mimeType": "text/html",
        "filename": "",
        "headers": [{"name": "Content-Type", "value": 'text/html; charset="UTF-8"'}],
        "body": {"size": len(body), "data": encoded(f"<div dir=ltr><p>{body}</p></div>")},
    }
    parts = [rich] if html else [plain, rich]
    return {
        "id": message_id,
        "threadId": thread_id,
        "labelIds": list(labels),
        "snippet": body[:50],
        "historyId": "905100",
        "internalDate": internal_date,
        "sizeEstimate": 4200,
        "payload": {
            "partId": "",
            "mimeType": "multipart/alternative",
            "filename": "",
            "headers": headers,
            "body": {"size": 0},
            "parts": parts,
        },
    }


def metadata_response(message_id: str, internal_date: str = "1764755000000") -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "id": message_id,
            "threadId": "thread-sent",
            "labelIds": ["SENT"],
            "internalDate": internal_date,
            "payload": {"headers": [{"name": "Message-ID", "value": f"<{message_id}@mail.gmail.com>"}]},
        },
    )
