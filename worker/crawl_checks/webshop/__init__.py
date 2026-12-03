from __future__ import annotations

from crawl_engine import Check, single_extract

from .engine import webshop_engine

NAMESPACE = "webshop"
ENGINE = f"{NAMESPACE}.engine"

WEBSHOP_CHECKS: dict[str, Check] = {
    ENGINE: single_extract(ENGINE, webshop_engine),
}
