from __future__ import annotations

from typing import Any

from pydantic import TypeAdapter, ValidationError

from ..handlers import JobControl, JobFailure
from ..models import ContractModel, Job
from ..settings import Settings
from .mail_format import addresses, headers_of, internal_time, plain_text
from .providers.gmail import GmailAccess, GmailNotFound, Mailbox, mail_account_of
from .providers.masking import masked_failures

SYNC_WINDOW_DAYS = 14
SKIPPED_LABELS = frozenset({"DRAFT", "SPAM", "TRASH"})
HISTORY_TYPE = "messageAdded"


class SenderIdentity(ContractModel):
    id: str
    email: str


_IDENTITIES = TypeAdapter(list[SenderIdentity])


def sender_identities(job: Job) -> list[SenderIdentity]:
    try:
        return _IDENTITIES.validate_python(job.context.get("sender_identities") or [])
    except ValidationError as error:
        raise JobFailure(f"invalid_sync_context: {error.error_count()} errors", retry=False) from None


def paged(mailbox: Mailbox, path: str, params: dict[str, Any]) -> list[dict[str, Any]]:
    pages = []
    token = None
    while True:
        page = mailbox.request("GET", path, params=params | ({"pageToken": token} if token else {}))
        pages.append(page)
        token = page.get("nextPageToken")
        if not token:
            return pages


def history_since(mailbox: Mailbox, cursor: str) -> tuple[list[str], str]:
    pages = paged(mailbox, "history", {"startHistoryId": cursor, "historyTypes": HISTORY_TYPE})
    ids = [
        added["message"]["id"]
        for page in pages
        for record in page.get("history") or []
        for added in record.get("messagesAdded") or []
        if (added.get("message") or {}).get("id")
    ]
    return ids, str(pages[-1].get("historyId") or cursor)


def recent_messages(mailbox: Mailbox) -> tuple[list[str], str]:
    pages = paged(mailbox, "messages", {"q": f"newer_than:{SYNC_WINDOW_DAYS}d"})
    ids = [message["id"] for page in pages for message in page.get("messages") or [] if message.get("id")]
    return ids, str(mailbox.profile.get("historyId") or "")


def changed_message_ids(mailbox: Mailbox, cursor: str | None) -> tuple[list[str], str, bool]:
    if cursor:
        try:
            ids, new_cursor = history_since(mailbox, cursor)
            return ids, new_cursor, False
        except GmailNotFound:
            pass
    ids, new_cursor = recent_messages(mailbox)
    return ids, new_cursor, True


def fetched_messages(mailbox: Mailbox, ids: list[str], control: JobControl) -> list[dict[str, Any]]:
    messages = []
    for message_id in dict.fromkeys(ids):
        control.raise_if_cancelled()
        try:
            message = mailbox.request("GET", f"messages/{message_id}", params={"format": "full"})
        except GmailNotFound:
            continue
        if not SKIPPED_LABELS & set(message.get("labelIds") or []):
            messages.append(message)
    return sorted(messages, key=lambda message: int(message.get("internalDate") or 0))


def sync_item(message: dict[str, Any], identity_email: str) -> dict[str, Any] | None:
    headers = headers_of(message)
    senders = addresses(headers.get("from", ""))
    recipients = addresses(headers.get("to", "")) + addresses(headers.get("cc", ""))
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
    return {key: value for key, value in item.items() if value or key in ("subject", "body")}


class SyncHandler:
    def __init__(self, access: GmailAccess) -> None:
        self._access = access

    def __call__(self, job: Job, control: JobControl) -> dict[str, Any]:
        account = mail_account_of(job)
        identities = sender_identities(job)
        with masked_failures(self._access.mask.redactor()) as redactor:
            mailbox = self._access.open(account, control, redactor)
            ids, cursor, full = changed_message_ids(mailbox, account.sync_cursor)
            messages = fetched_messages(mailbox, ids, control)
            saved = 0
            for position, identity in enumerate(identities):
                items = [item for message in messages if (item := sync_item(message, identity.email))]
                last = position == len(identities) - 1
                saved += (
                    control.rpc(
                        "save_messages",
                        {
                            "p_job_id": str(job.id),
                            "p_worker": control.worker,
                            "p_sender_identity_id": identity.id,
                            "p_messages": items,
                            "p_cursor": (cursor or None) if last else None,
                        },
                    )
                    or 0
                )
            return {"messages": len(messages), "saved": saved, "cursor": cursor, "full_sync": full}


def sync_handler(settings: Settings) -> SyncHandler:
    return SyncHandler(GmailAccess.from_settings(settings))
