from __future__ import annotations

from crawl_engine import Check, single_extract

from .company_info import company_info
from .phones import phones

NAMESPACE = "hu"
COMPANY_INFO = f"{NAMESPACE}.company_info"
PHONES = f"{NAMESPACE}.phones"

HU_CHECKS: dict[str, Check] = {
    COMPANY_INFO: single_extract(COMPANY_INFO, company_info),
    PHONES: single_extract(PHONES, phones),
}
