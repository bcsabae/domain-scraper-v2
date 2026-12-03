from __future__ import annotations

from crawl_checks.core import CORE_CHECKS
from crawl_checks.hu import HU_CHECKS
from crawl_checks.webshop import WEBSHOP_CHECKS
from crawl_engine import merge_registries

CHECKS = merge_registries(CORE_CHECKS, HU_CHECKS, WEBSHOP_CHECKS)
DEFAULT_CHECKS = tuple(CORE_CHECKS)
