from __future__ import annotations

from collections.abc import Callable, Sequence

from ..handlers import Handler, HandlerRegistry
from .backfill import backfill
from .crawl import CrawlHandler
from .enrich import enrich_handler
from .gmail_send import send_handler
from .gmail_sync import sync_handler
from .kind_setup import KindSetup
from .purge import purge
from .registry import registry_handler
from .webhook import WebhookHandler

HandlerFactory = Callable[[KindSetup], Handler]

HANDLER_FACTORIES: tuple[tuple[str, HandlerFactory], ...] = (
    ("crawl", lambda setup: CrawlHandler(setup.settings.workspace_id)),
    ("backfill", lambda setup: backfill),
    ("purge", lambda setup: purge),
    ("webhook", lambda setup: WebhookHandler()),
    ("registry", registry_handler),
    ("enrich", enrich_handler),
    ("send", send_handler),
    ("sync", sync_handler),
)


def build_registry(
    setup: KindSetup, factories: Sequence[tuple[str, HandlerFactory]] = HANDLER_FACTORIES
) -> HandlerRegistry:
    return HandlerRegistry({kind: factory(setup) for kind, factory in factories if kind in setup.settings.kinds})
