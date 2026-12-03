from __future__ import annotations

import base64
import binascii
import html
from datetime import UTC, datetime
from email.errors import HeaderParseError
from email.header import decode_header, make_header
from email.headerregistry import Address
from email.message import EmailMessage
from email.utils import getaddresses
from typing import Any

from bs4 import BeautifulSoup
from pydantic import Field

from ..handlers import JobFailure
from ..models import ContractModel

SIGNATURE_SEPARATOR = "<br>--<br>"
PLAIN = "text/plain"
HTML = "text/html"
DEFAULT_CHARSET = "utf-8"
MILLIS_PER_SECOND = 1000


class OutgoingMessage(ContractModel):
    id: str
    to_email: str = Field(min_length=3)
    subject: str = ""
    body: str = ""
    provider_draft_id: str | None = None
    thread_id: str | None = None
    in_reply_to: str | None = None


class Sender(ContractModel):
    id: str
    email: str = Field(min_length=3)
    display_name: str | None = None
    signature_html: str | None = None


def our_message_id(message: OutgoingMessage, sender: Sender) -> str:
    return f"<{message.id}@{sender.email.rsplit('@', 1)[-1]}>"


def outgoing_mime(message: OutgoingMessage, sender: Sender) -> EmailMessage:
    email = EmailMessage()
    try:
        email["From"] = Address(display_name=sender.display_name or "", addr_spec=sender.email)
        email["To"] = message.to_email
        email["Subject"] = message.subject
        email["Message-ID"] = our_message_id(message, sender)
        if message.in_reply_to:
            email["In-Reply-To"] = message.in_reply_to
            email["References"] = message.in_reply_to
    except (ValueError, IndexError, HeaderParseError):
        raise JobFailure("invalid_message_headers", retry=False) from None
    email.set_content(message.body)
    if sender.signature_html:
        html_body = html.escape(message.body, quote=False).replace("\n", "<br>")
        email.add_alternative(f"<div>{html_body}</div>{SIGNATURE_SEPARATOR}{sender.signature_html}", subtype="html")
    return email


def raw_message(email: EmailMessage) -> str:
    return base64.urlsafe_b64encode(email.as_bytes()).decode("ascii")


def headers_of(message: dict[str, Any]) -> dict[str, str]:
    headers: dict[str, str] = {}
    for header in (message.get("payload") or {}).get("headers") or []:
        name = str(header.get("name") or "").lower()
        headers.setdefault(name, str(header.get("value") or ""))
    return headers


def addresses(value: str) -> list[str]:
    return [address.lower() for _, address in getaddresses([value]) if "@" in address]


def header_text(value: str) -> str:
    try:
        decoded = str(make_header(decode_header(value)))
    except (HeaderParseError, LookupError, UnicodeDecodeError):
        decoded = value
    return " ".join(decoded.split())


def internal_millis(message: dict[str, Any]) -> int | None:
    millis = str(message.get("internalDate") or "")
    return int(millis) if millis.isdigit() else None


def internal_time(message: dict[str, Any]) -> str | None:
    millis = internal_millis(message)
    if millis is None:
        return None
    return datetime.fromtimestamp(millis / MILLIS_PER_SECOND, UTC).isoformat()


def part_charset(part: dict[str, Any]) -> str:
    for header in part.get("headers") or []:
        if str(header.get("name") or "").lower() == "content-type":
            for parameter in str(header.get("value") or "").split(";")[1:]:
                key, _, value = parameter.strip().partition("=")
                if key.lower() == "charset" and value:
                    return value.strip('"')
    return DEFAULT_CHARSET


def decoded_part(part: dict[str, Any]) -> str:
    data = (part.get("body") or {}).get("data") or ""
    try:
        raw = base64.urlsafe_b64decode(data + "=" * (-len(data) % 4))
    except (binascii.Error, ValueError):
        return ""
    try:
        return raw.decode(part_charset(part), errors="replace")
    except LookupError:
        return raw.decode(DEFAULT_CHARSET, errors="replace")


def first_part(part: dict[str, Any], mime_type: str) -> dict[str, Any] | None:
    if part.get("mimeType") == mime_type and not part.get("filename"):
        return part
    for child in part.get("parts") or []:
        found = first_part(child, mime_type)
        if found is not None:
            return found
    return None


def plain_text(message: dict[str, Any]) -> str:
    payload = message.get("payload") or {}
    plain = first_part(payload, PLAIN)
    if plain is not None:
        return decoded_part(plain).strip()
    rich = first_part(payload, HTML)
    if rich is not None:
        return BeautifulSoup(decoded_part(rich), "html.parser").get_text("\n").strip()
    return ""
