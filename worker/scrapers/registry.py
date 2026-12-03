from intel_framework import merge_registries
from scrapers.core import CORE_CHECKS
from scrapers.hu import HU_CHECKS
from scrapers.webshop import WEBSHOP_CHECKS

CHECKS = merge_registries(CORE_CHECKS, HU_CHECKS, WEBSHOP_CHECKS)
DEFAULT_CHECKS = tuple(CORE_CHECKS)
