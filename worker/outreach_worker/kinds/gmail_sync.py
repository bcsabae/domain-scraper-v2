from __future__ import annotations

from collections.abc import Iterator, Sequence
from typing import Any

from pydantic import ValidationError

from crawl_engine.validation import validation_summary

from ..handlers import JobControl, JobFailure
from ..models import ContractModel, Job
from .job_context import optional_context_part
from .kind_setup import KindSetup
from .mail_format import addresses, headers_of, internal_time, plain_text
from .providers import gmail
from .providers.gmail import GmailAccess, Mailbox, MailboxProfile, mail_account_of
from .values import present

SYNC_WINDOW_DAYS = 14
SKIPPED_LABELS = frozenset({"DRAFT", "SPAM", "TRASH"})
KEPT_EVEN_IF_EMPTY = ("subject", "body")
METADATA = "metadata"
FULL = "full"
ADDRESS_HEADERS = ("From", "To", "Cc")
RELEVANCE_CHUNK_SIZE = 500
SAVE_CHUNK_SIZE = 50


class SenderIdentity(ContractModel):
    id: str
    email: str


class Relevance(ContractModel):
    relevant: list[str]


def chunks[Item](items: Sequence[Item], size: int) -> Iterator[Sequence[Item]]:
    for start in range(0, len(items), size):
        yield items[start : start + size]


def history_since(mailbox: Mailbox, cursor: str) -> tuple[list[str], str] | None:
    pages = mailbox.history_pages(cursor)
    if pages is None:
        return None
    ids = [
        added["message"]["id"]
        for page in pages
        for record in page.get("history") or []
        for added in record.get("messagesAdded") or []
        if (added.get("message") or {}).get("id")
    ]
    return ids, str(pages[-1].get("historyId") or cursor)


def recent_message_ids(mailbox: Mailbox) -> list[str]:
    pages = mailbox.message_pages(f"newer_than:{SYNC_WINDOW_DAYS}d")
    return [message["id"] for page in pages for message in page.get("messages") or [] if message.get("id")]


def changed_message_ids(
    mailbox: Mailbox, profile: MailboxProfile, cursor: str | None
) -> tuple[list[str], str | None, bool]:
    history = history_since(mailbox, cursor) if cursor else None
    if history is not None:
        return *history, False
    return recent_message_ids(mailbox), profile.history_id, True


def kept_messages(mailbox: Mailbox, ids: list[str], fmt: str, control: JobControl, *headers: str) -> list[dict]:
    messages = []
    for message_id in dict.fromkeys(ids):
        control.raise_if_cancelled()
        message = mailbox.message(message_id, fmt, headers)
        if message is not None and not SKIPPED_LABELS & set(message.get("labelIds") or []):
            messages.append(message)
    return messages


def involved_addresses(message: dict[str, Any]) -> tuple[list[str], list[str]]:
    headers = headers_of(message)
    return addresses(headers.get("from", "")), addresses(headers.get("to", "")) + addresses(headers.get("cc", ""))


def involves(message: dict[str, Any], identities: list[SenderIdentity]) -> bool:
    senders, recipients = involved_addresses(message)
    emails = {identity.email.lower() for identity in identities}
    return bool(senders) and (senders[0] in emails or bool(emails & set(recipients)))


def relevance_item(message: dict[str, Any]) -> dict[str, Any]:
    senders, recipients = involved_addresses(message)
    return present(
        {"key": message["id"], "from_email": senders[0], "to_emails": recipients, "thread_id": message.get("threadId")}
    )


def relevant_ids(job: Job, control: JobControl, candidates: list[dict[str, Any]]) -> set[str]:
    relevant: set[str] = set()
    for chunk in chunks([relevance_item(message) for message in candidates], RELEVANCE_CHUNK_SIZE):
        answer = control.save("sync_relevance", job, p_items=list(chunk))
        try:
            relevant.update(Relevance.model_validate(answer).relevant)
        except ValidationError as error:
            raise JobFailure(f"invalid_sync_relevance: {validation_summary(error)}", retry=True) from None
    return relevant


def sync_item(message: dict[str, Any], identity_email: str) -> dict[str, Any] | None:
    headers = headers_of(message)
    senders, recipients = involved_addresses(message)
    identity = identity_email.lower()
    if not senders:
        return None
    if senders[0] == identity:
        side = {
            "direction": "out",
            "to_email": recipients[0] if recipients else None,
            "sent_at": internal_time(message),
        }
    elif identity in recipients:
        side = {"direction": "in", "to_email": identity, "received_at": internal_time(message)}
    else:
        return None
    item = side | {
        "provider_message_id": message.get("id"),
        "rfc822_message_id": headers.get("message-id", "").strip(),
        "in_reply_to": headers.get("in-reply-to", "").strip(),
        "thread_id": message.get("threadId"),
        "from_email": senders[0],
        "subject": headers.get("subject", ""),
        "body": plain_text(message),
    }
    return present(item, KEPT_EVEN_IF_EMPTY)


def save_identity_messages(
    job: Job, control: JobControl, identity: SenderIdentity, messages: list[dict[str, Any]]
) -> int:
    items = [item for message in messages if (item := sync_item(message, identity.email))]
    saved = 0
    for chunk in chunks(items, SAVE_CHUNK_SIZE):
        saved += (
            control.save("save_messages", job, p_sender_identity_id=identity.id, p_messages=list(chunk), p_cursor=None)
            or 0
        )
    return saved


class SyncHandler:
    def __init__(self, access: GmailAccess) -> None:
        self._access = access

    def __call__(self, job: Job, control: JobControl) -> dict[str, Any]:
        account = mail_account_of(job)
        identities = optional_context_part(job, "sender_identities", list[SenderIdentity], "sender_identities") or []
        opened = self._access.open(account, control)
        if not identities:
            return {"scanned": 0, "messages": 0, "saved": 0, "cursor": opened.profile.history_id, "full_sync": False}
        ids, cursor, full = changed_message_ids(opened.mailbox, opened.profile, account.sync_cursor)
        candidates = [
            message
            for message in kept_messages(opened.mailbox, ids, METADATA, control, *ADDRESS_HEADERS)
            if involves(message, identities)
        ]
        relevant = relevant_ids(job, control, candidates) if candidates else set()
        wanted = [message["id"] for message in candidates if message["id"] in relevant]
        messages = sorted(
            kept_messages(opened.mailbox, wanted, FULL, control),
            key=lambda message: int(message.get("internalDate") or 0),
        )
        saved = sum(save_identity_messages(job, control, identity, messages) for identity in identities)
        return {
            "scanned": len(candidates),
            "messages": len(messages),
            "saved": saved,
            "cursor": cursor,
            "full_sync": full,
        }


def sync_handler(setup: KindSetup) -> SyncHandler:
    return SyncHandler(gmail.PLUGIN.required(setup))
