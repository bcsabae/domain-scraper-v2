from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from pydantic import Field, ValidationError

from ..handlers import JobControl, JobFailure
from ..models import ContractModel, Job
from ..settings import Settings
from .mail_format import headers_of, internal_time, outgoing_mime, raw_message
from .providers.gmail import GmailAccess, GmailNotFound, Mailbox, mail_account_of
from .providers.masking import masked_failures

CREATE_DRAFT = "create_draft"
SEND = "send"
ACTIONS = frozenset({CREATE_DRAFT, SEND})
MESSAGE_ID_HEADER = "Message-ID"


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


class SendContext(ContractModel):
    message: OutgoingMessage
    sender: Sender


def send_context(job: Job) -> SendContext:
    if not job.context.get("message"):
        raise JobFailure("message_not_found", retry=False)
    try:
        return SendContext.model_validate(job.context)
    except ValidationError as error:
        raise JobFailure(f"invalid_send_context: {error.error_count()} errors", retry=False) from None


def send_action(job: Job) -> str:
    action = job.payload.get("action")
    if action not in ACTIONS:
        raise JobFailure(f"invalid_send_action: {action}", retry=False)
    return action


def raw_of(context: SendContext) -> str:
    message, sender = context.message, context.sender
    email = outgoing_mime(
        sender.email,
        sender.display_name,
        message.to_email,
        message.subject,
        message.body,
        sender.signature_html,
        message.in_reply_to,
    )
    return raw_message(email)


def outgoing_body(raw: str, thread_id: str | None) -> dict[str, Any]:
    return {"raw": raw, "threadId": thread_id} if thread_id else {"raw": raw}


def message_details(mailbox: Mailbox, message_id: str) -> dict[str, Any]:
    try:
        return mailbox.request(
            "GET", f"messages/{message_id}", params={"format": "metadata", "metadataHeaders": MESSAGE_ID_HEADER}
        )
    except (JobFailure, GmailNotFound):
        return {}


def delivered(mailbox: Mailbox, sent: dict[str, Any]) -> dict[str, Any]:
    details = message_details(mailbox, sent["id"])
    result = {
        "provider_message_id": sent["id"],
        "rfc822_message_id": headers_of(details).get("message-id"),
        "thread_id": sent.get("threadId") or details.get("threadId"),
        "sent_at": internal_time(details) if details.get("internalDate") else datetime.now(UTC).isoformat(),
    }
    return {key: value for key, value in result.items() if value}


def create_draft(mailbox: Mailbox, context: SendContext) -> dict[str, Any]:
    body = {"message": outgoing_body(raw_of(context), context.message.thread_id)}
    draft = mailbox.request("POST", "drafts", json=body)
    draft_message = draft.get("message") or {}
    details = message_details(mailbox, draft_message["id"]) if draft_message.get("id") else {}
    result = {
        "provider_draft_id": draft.get("id"),
        "rfc822_message_id": headers_of(details).get("message-id"),
        "thread_id": draft_message.get("threadId"),
    }
    return {key: value for key, value in result.items() if value}


def send_now(mailbox: Mailbox, context: SendContext) -> dict[str, Any]:
    draft_id = context.message.provider_draft_id
    if draft_id:
        try:
            sent = mailbox.request("POST", "drafts/send", json={"id": draft_id})
        except GmailNotFound:
            raise JobFailure("draft_not_found", retry=False) from None
    else:
        sent = mailbox.request("POST", "messages/send", json=outgoing_body(raw_of(context), context.message.thread_id))
    if not sent.get("id"):
        raise JobFailure("gmail_invalid_response: no message id", retry=False)
    return delivered(mailbox, sent)


class SendHandler:
    def __init__(self, access: GmailAccess) -> None:
        self._access = access

    def __call__(self, job: Job, control: JobControl) -> dict[str, Any]:
        action = send_action(job)
        context = send_context(job)
        account = mail_account_of(job)
        with masked_failures(self._access.mask.redactor()) as redactor:
            mailbox = self._access.open(account, control, redactor)
            control.raise_if_cancelled()
            if action == CREATE_DRAFT:
                return create_draft(mailbox, context)
            return send_now(mailbox, context)


def send_handler(settings: Settings) -> SendHandler:
    return SendHandler(GmailAccess.from_settings(settings))
