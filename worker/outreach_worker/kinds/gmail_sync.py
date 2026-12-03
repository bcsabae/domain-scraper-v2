from __future__ import annotations

from typing import Any

from ..handlers import JobControl
from ..models import ContractModel, Job
from .job_context import optional_context_part
from .kind_setup import KindSetup
from .mail_format import addresses, headers_of, internal_time, plain_text
from .providers import gmail
from .providers.gmail import GmailAccess, GmailNotFound, Mailbox, mail_account_of
from .values import present

SYNC_WINDOW_DAYS = 14
SKIPPED_LABELS = frozenset({"DRAFT", "SPAM", "TRASH"})
HISTORY_TYPE = "messageAdded"
KEPT_EVEN_IF_EMPTY = ("subject", "body")


class SenderIdentity(ContractModel):
    id: str
    email: str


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


def profile_cursor(mailbox: Mailbox) -> str | None:
    history_id = mailbox.profile.get("historyId")
    return str(history_id) if history_id else None


def recent_messages(mailbox: Mailbox) -> tuple[list[str], str | None]:
    pages = paged(mailbox, "messages", {"q": f"newer_than:{SYNC_WINDOW_DAYS}d"})
    ids = [message["id"] for page in pages for message in page.get("messages") or [] if message.get("id")]
    return ids, profile_cursor(mailbox)


def changed_message_ids(mailbox: Mailbox, cursor: str | None) -> tuple[list[str], str | None, bool]:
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
    return present(item, KEPT_EVEN_IF_EMPTY)


def cursor_saved_by(identity: SenderIdentity, identities: list[SenderIdentity], cursor: str | None) -> str | None:
    return cursor if identity is identities[-1] else None


def save_identity_messages(
    job: Job, control: JobControl, identity: SenderIdentity, messages: list[dict[str, Any]], cursor: str | None
) -> int:
    items = [item for message in messages if (item := sync_item(message, identity.email))]
    saved = control.rpc(
        "save_messages",
        {
            "p_job_id": str(job.id),
            "p_worker": control.worker,
            "p_sender_identity_id": identity.id,
            "p_messages": items,
            "p_cursor": cursor,
        },
    )
    return saved or 0


class SyncHandler:
    def __init__(self, access: GmailAccess) -> None:
        self._access = access

    def __call__(self, job: Job, control: JobControl) -> dict[str, Any]:
        account = mail_account_of(job)
        identities = optional_context_part(job, "sender_identities", list[SenderIdentity], "sender_identities") or []
        mailbox = self._access.open(account, control)
        if not identities:
            return {"messages": 0, "saved": 0, "cursor": profile_cursor(mailbox), "full_sync": False}
        ids, cursor, full = changed_message_ids(mailbox, account.sync_cursor)
        messages = fetched_messages(mailbox, ids, control)
        saved = sum(
            save_identity_messages(job, control, identity, messages, cursor_saved_by(identity, identities, cursor))
            for identity in identities
        )
        return {"messages": len(messages), "saved": saved, "cursor": cursor, "full_sync": full}


def sync_handler(setup: KindSetup) -> SyncHandler:
    return SyncHandler(gmail.PLUGIN.required(setup))
