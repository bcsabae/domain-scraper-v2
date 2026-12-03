from __future__ import annotations

from collections.abc import Callable, Sequence

from ..handlers import Handler, HandlerRegistry
from ..settings import Settings
from .backfill import backfill
from .crawl import CrawlHandler
from .enrich import enrich_handler
from .gmail_send import send_handler
from .gmail_sync import sync_handler
from .purge import purge
from .registry import registry_handler
from .webhook import WebhookHandler

HandlerFactory = Callable[[Settings], Handler]

HANDLER_FACTORIES: tuple[tuple[str, HandlerFactory], ...] = (
    ("crawl", lambda settings: CrawlHandler(settings.workspace_id)),
    ("backfill", lambda settings: backfill),
    ("purge", lambda settings: purge),
    ("webhook", lambda settings: WebhookHandler()),
    ("registry", registry_handler),
    ("enrich", enrich_handler),
    ("send", send_handler),
    ("sync", sync_handler),
)


def build_registry(
    settings: Settings, factories: Sequence[tuple[str, HandlerFactory]] = HANDLER_FACTORIES
) -> HandlerRegistry:
    return HandlerRegistry({kind: factory(settings) for kind, factory in factories if kind in settings.kinds})
