from __future__ import annotations

import base64
import binascii
import html
from datetime import UTC, datetime
from email.errors import HeaderParseError
from email.headerregistry import Address
from email.message import EmailMessage
from email.utils import getaddresses
from typing import Any

from bs4 import BeautifulSoup

from ..handlers import JobFailure

SIGNATURE_SEPARATOR = "<br>--<br>"
PLAIN = "text/plain"
HTML = "text/html"


def outgoing_mime(
    sender_email: str,
    display_name: str | None,
    to_email: str,
    subject: str,
    body: str,
    signature_html: str | None,
    in_reply_to: str | None,
) -> EmailMessage:
    email = EmailMessage()
    try:
        email["From"] = Address(display_name=display_name or "", addr_spec=sender_email)
        email["To"] = to_email
        email["Subject"] = subject
        if in_reply_to:
            email["In-Reply-To"] = in_reply_to
            email["References"] = in_reply_to
    except (ValueError, IndexError, HeaderParseError):
        raise JobFailure("invalid_message_headers", retry=False) from None
    email.set_content(body)
    if signature_html:
        html_body = html.escape(body, quote=False).replace("\n", "<br>")
        email.add_alternative(f"<div>{html_body}</div>{SIGNATURE_SEPARATOR}{signature_html}", subtype="html")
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


def internal_time(message: dict[str, Any]) -> str:
    millis = str(message.get("internalDate") or "")
    moment = datetime.fromtimestamp(int(millis) / 1000, UTC) if millis.isdigit() else datetime.now(UTC)
    return moment.isoformat()


def part_charset(part: dict[str, Any]) -> str:
    for header in part.get("headers") or []:
        if str(header.get("name") or "").lower() == "content-type":
            for parameter in str(header.get("value") or "").split(";")[1:]:
                key, _, value = parameter.strip().partition("=")
                if key.lower() == "charset" and value:
                    return value.strip('"')
    return "utf-8"


def decoded_part(part: dict[str, Any]) -> str:
    data = (part.get("body") or {}).get("data") or ""
    try:
        raw = base64.urlsafe_b64decode(data + "=" * (-len(data) % 4))
    except (binascii.Error, ValueError):
        return ""
    try:
        return raw.decode(part_charset(part), errors="replace")
    except LookupError:
        return raw.decode("utf-8", errors="replace")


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
