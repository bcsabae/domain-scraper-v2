from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from ..handlers import JobControl, JobFailure
from ..models import Job
from ..settings import Settings
from .job_context import context_part
from .mail_format import OutgoingMessage, Sender, internal_time, our_message_id, outgoing_mime, raw_message
from .providers import gmail
from .providers.gmail import GmailAccess, GmailNotFound, Mailbox, mail_account_of
from .values import present

CREATE_DRAFT = "create_draft"
SEND = "send"
ACTIONS = frozenset({CREATE_DRAFT, SEND})


def send_action(job: Job) -> str:
    action = job.payload.get("action")
    if action not in ACTIONS:
        raise JobFailure(f"invalid_send_action: {action}", retry=False)
    return action


def outgoing_body(message: OutgoingMessage, sender: Sender) -> dict[str, Any]:
    raw = raw_message(outgoing_mime(message, sender))
    return {"raw": raw, "threadId": message.thread_id} if message.thread_id else {"raw": raw}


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


def sent_through_draft(mailbox: Mailbox, draft_id: str, rfc822_message_id: str) -> dict[str, Any]:
    try:
        return mailbox.request("POST", "drafts/send", json={"id": draft_id})
    except GmailNotFound:
        already_sent = mailbox.sent_message_id(rfc822_message_id)
        if already_sent is None:
            raise JobFailure("draft_not_found", retry=False) from None
        return {"id": already_sent}


def sent_once(mailbox: Mailbox, message: OutgoingMessage, sender: Sender, rfc822_message_id: str) -> dict[str, Any]:
    already_sent = mailbox.sent_message_id(rfc822_message_id)
    if already_sent is not None:
        return {"id": already_sent}
    return mailbox.request("POST", "messages/send", json=outgoing_body(message, sender))


def result_never_failing_after_send(mailbox: Mailbox, sent: dict[str, Any], rfc822_message_id: str) -> dict[str, Any]:
    known = {
        "provider_message_id": sent["id"],
        "rfc822_message_id": rfc822_message_id,
        "thread_id": sent.get("threadId"),
    }
    try:
        details = mailbox.request("GET", f"messages/{sent['id']}", params={"format": "metadata"})
    except (JobFailure, GmailNotFound):
        return present(known) | {"sent_at": datetime.now(UTC).isoformat(), "details_unavailable": True}
    return present(
        known
        | {
            "thread_id": known["thread_id"] or details.get("threadId"),
            "sent_at": internal_time(details) or datetime.now(UTC).isoformat(),
        }
    )


def send_message(mailbox: Mailbox, message: OutgoingMessage, sender: Sender) -> dict[str, Any]:
    rfc822_message_id = our_message_id(message, sender)
    if message.provider_draft_id:
        sent = sent_through_draft(mailbox, message.provider_draft_id, rfc822_message_id)
    else:
        sent = sent_once(mailbox, message, sender, rfc822_message_id)
    if not sent.get("id"):
        raise JobFailure("gmail_invalid_response: no message id", retry=True)
    return result_never_failing_after_send(mailbox, sent, rfc822_message_id)


class SendHandler:
    def __init__(self, access: GmailAccess) -> None:
        self._access = access

    def __call__(self, job: Job, control: JobControl) -> dict[str, Any]:
        action = send_action(job)
        message = context_part(job, "message", OutgoingMessage, "message")
        sender = context_part(job, "sender", Sender, "sender")
        account = mail_account_of(job)
        mailbox = self._access.open(account, control)
        control.raise_if_cancelled()
        if action == CREATE_DRAFT:
            return create_draft(mailbox, message, sender)
        return send_message(mailbox, message, sender)


def send_handler(settings: Settings) -> SendHandler:
    return SendHandler(gmail.PLUGIN.built(settings))
