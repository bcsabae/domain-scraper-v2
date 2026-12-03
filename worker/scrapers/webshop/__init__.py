from intel_framework import Check, single_extract

from .engine import webshop_engine

WEBSHOP_CHECKS: dict[str, Check] = {
    "webshop_engine": single_extract("webshop_engine", webshop_engine),
}
