from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from ..handlers import JobControl, JobFailure
from ..models import Job
from .job_context import context_part
from .kind_setup import KindSetup
from .mail_format import (
    MILLIS_PER_SECOND,
    OutgoingMessage,
    Sender,
    addresses,
    header_text,
    headers_of,
    internal_millis,
    internal_time,
    our_message_id,
    outgoing_mime,
    raw_message,
)
from .providers import gmail
from .providers.gmail import GmailAccess, GmailNotFound, Mailbox, mail_account_of
from .providers.http_calls import invalid_response
from .values import present

CREATE_DRAFT = "create_draft"
SEND = "send"
ACTIONS = frozenset({CREATE_DRAFT, SEND})
SENT_LOOKBACK = timedelta(days=1)
SENT_CANDIDATES_LIMIT = 20
MATCHED_HEADERS = ("Subject", "To")

Clock = Callable[[], datetime]


def utc_now() -> datetime:
    return datetime.now(UTC)


def send_action(job: Job) -> str:
    action = job.payload.get("action")
    if action not in ACTIONS:
        raise JobFailure(f"invalid_send_action: {action}", retry=False)
    return action


def outgoing_body(message: OutgoingMessage, sender: Sender) -> dict[str, Any]:
    raw = raw_message(outgoing_mime(message, sender))
    return {"raw": raw, "threadId": message.thread_id} if message.thread_id else {"raw": raw}


@dataclass(frozen=True)
class SentCopy:
    rfc822_message_id: str
    recipient: str
    subject: str
    thread_id: str | None
    since: datetime

    @classmethod
    def of(cls, message: OutgoingMessage, sender: Sender, now: datetime) -> SentCopy:
        return cls(
            rfc822_message_id=our_message_id(message, sender),
            recipient=message.to_email.lower(),
            subject=header_text(message.subject),
            thread_id=message.thread_id,
            since=now - SENT_LOOKBACK,
        )

    def in_thread(self, candidate: dict[str, Any]) -> bool:
        return self.thread_id is None or candidate.get("threadId") == self.thread_id

    def matches(self, details: dict[str, Any]) -> bool:
        headers = headers_of(details)
        sent_millis = internal_millis(details)
        return (
            header_text(headers.get("subject", "")) == self.subject
            and self.recipient in addresses(headers.get("to", ""))
            and sent_millis is not None
            and sent_millis >= self.since.timestamp() * MILLIS_PER_SECOND
        )


def sent_by_headers(mailbox: Mailbox, copy: SentCopy) -> str | None:
    for candidate in mailbox.sent_since(copy.recipient, copy.since, SENT_CANDIDATES_LIMIT):
        if not candidate.get("id") or not copy.in_thread(candidate):
            continue
        params = {"format": "metadata", "metadataHeaders": list(MATCHED_HEADERS)}
        try:
            details = mailbox.request("GET", f"messages/{candidate['id']}", params=params)
        except GmailNotFound:
            continue
        if copy.matches(details):
            return candidate["id"]
    return None


def already_sent(mailbox: Mailbox, copy: SentCopy) -> dict[str, Any] | None:
    found = mailbox.sent_message_id(copy.rfc822_message_id) or sent_by_headers(mailbox, copy)
    return None if found is None else {"id": found}


def create_draft(mailbox: Mailbox, message: OutgoingMessage, sender: Sender) -> dict[str, Any]:
    rfc822_message_id = our_message_id(message, sender)
    draft = mailbox.existing_draft(rfc822_message_id) or mailbox.request(
        "POST", "drafts", json={"message": outgoing_body(message, sender)}
    )
    return present(
        {
            "provider_draft_id": draft.get("id"),
            "rfc822_message_id": rfc822_message_id,
            "thread_id": (draft.get("message") or {}).get("threadId") or message.thread_id,
        }
    )


def sent_through_draft(mailbox: Mailbox, draft_id: str, copy: SentCopy) -> dict[str, Any]:
    try:
        return mailbox.request("POST", "drafts/send", json={"id": draft_id})
    except GmailNotFound:
        sent = already_sent(mailbox, copy)
        if sent is None:
            raise JobFailure("draft_not_found", retry=False) from None
        return sent


def sent_once(mailbox: Mailbox, body: dict[str, Any], copy: SentCopy) -> dict[str, Any]:
    return already_sent(mailbox, copy) or mailbox.request("POST", "messages/send", json=body)


def result_never_failing_after_send(
    mailbox: Mailbox, sent: dict[str, Any], rfc822_message_id: str, now: datetime
) -> dict[str, Any]:
    known = {
        "provider_message_id": sent["id"],
        "rfc822_message_id": rfc822_message_id,
        "thread_id": sent.get("threadId"),
    }
    try:
        details = mailbox.request("GET", f"messages/{sent['id']}", params={"format": "metadata"})
    except (JobFailure, GmailNotFound):
        return present(known) | {"sent_at": now.isoformat(), "details_unavailable": True}
    return present(
        known
        | {
            "thread_id": known["thread_id"] or details.get("threadId"),
            "sent_at": internal_time(details) or now.isoformat(),
        }
    )


def send_message(mailbox: Mailbox, message: OutgoingMessage, sender: Sender, now: datetime) -> dict[str, Any]:
    copy = SentCopy.of(message, sender, now)
    if message.provider_draft_id:
        sent = sent_through_draft(mailbox, message.provider_draft_id, copy)
    else:
        sent = sent_once(mailbox, outgoing_body(message, sender), copy)
    if not sent.get("id"):
        raise invalid_response(gmail.NAME, "no message id")
    return result_never_failing_after_send(mailbox, sent, copy.rfc822_message_id, now)


class SendHandler:
    def __init__(self, access: GmailAccess, clock: Clock = utc_now) -> None:
        self._access = access
        self._clock = clock

    def __call__(self, job: Job, control: JobControl) -> dict[str, Any]:
        action = send_action(job)
        message = context_part(job, "message", OutgoingMessage, "message")
        sender = context_part(job, "sender", Sender, "sender")
        account = mail_account_of(job)
        mailbox = self._access.open(account, control)
        control.raise_if_cancelled()
        if action == CREATE_DRAFT:
            return create_draft(mailbox, message, sender)
        return send_message(mailbox, message, sender, self._clock())


def send_handler(setup: KindSetup) -> SendHandler:
    return SendHandler(gmail.PLUGIN.required(setup))
