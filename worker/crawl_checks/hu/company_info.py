from __future__ import annotations

import re

from crawl_engine import CrawlResult, EngineConfig

TAX_NUMBER_RE = re.compile(r"(?<!\d)(\d{8})[-\s]?(\d)[-\s]?(\d{2})(?!\d)")
REG_NUMBER_RE = re.compile(r"(?<!\d)(\d{2})-(\d{2})-(\d{6})(?!\d)")

TAX_VAT_CODES = {"1", "2", "3", "4", "5"}
TAX_AREA_CODES = (
    {f"{n:02d}" for n in range(2, 21)} | {f"{n:02d}" for n in range(22, 41)} | {"41", "42", "43", "44", "51"}
)
TAX_CHECK_WEIGHTS = (9, 7, 3, 1, 9, 7, 3)

REG_COURTS = {f"{n:02d}" for n in range(1, 21)}
REG_FORMS = {f"{n:02d}" for n in range(1, 24)}

LEGAL_FORM_RE = re.compile(
    r"([A-ZÁÉÍÓÖŐÜŰ][^\n\r]{2,80}?"
    r"(?:"
    r"Korlátolt\s+Felelősségű\s+Társaság"
    r"|Betéti\s+Társaság"
    r"|Zártkörűen\s+Működő\s+Részvénytársaság"
    r"|Nyilvánosan\s+Működő\s+Részvénytársaság"
    r"|Közkereseti\s+Társaság"
    r"|Kft\.?"
    r"|Bt\.?"
    r"|Zrt\.?"
    r"|Nyrt\.?"
    r"|Kkt\.?"
    r"))",
    re.IGNORECASE | re.UNICODE,
)

UNCLASSIFIED_PAGE_TYPES = ("other", "product")
NAME_PAGE_GROUPS = (("imprint",), ("about",), ("privacy",), ("terms",), UNCLASSIFIED_PAGE_TYPES)
NUMBER_PAGE_GROUPS = (
    ("imprint",),
    ("terms",),
    ("privacy",),
    ("about",),
    ("contact",),
    ("home",),
    UNCLASSIFIED_PAGE_TYPES,
)

TAX_NUMBER = "tax_number"
REGISTRATION_NUMBER = "registration_number"
COMPANY_NAME = "company_name"
NAME_SEPARATOR = ":"
NUMBER_SEPARATOR = "-"
EMPTY_TAX_BASE = "00000000"
EMPTY_REG_SERIAL = "000000"


def valid_tax_number(base: str, vat: str, area: str) -> bool:
    if base == EMPTY_TAX_BASE or vat not in TAX_VAT_CODES or area not in TAX_AREA_CODES:
        return False
    total = sum(int(d) * w for d, w in zip(base, TAX_CHECK_WEIGHTS, strict=False))
    return (10 - total % 10) % 10 == int(base[7])


def valid_reg_number(court: str, form: str, serial: str) -> bool:
    return court in REG_COURTS and form in REG_FORMS and serial != EMPTY_REG_SERIAL


def find_tax_number(text: str) -> str | None:
    for match in TAX_NUMBER_RE.finditer(text):
        if valid_tax_number(*match.groups()):
            return NUMBER_SEPARATOR.join(match.groups())
    return None


def find_reg_number(text: str) -> str | None:
    for match in REG_NUMBER_RE.finditer(text):
        if valid_reg_number(*match.groups()):
            return NUMBER_SEPARATOR.join(match.groups())
    return None


def _numbers(crawl: CrawlResult) -> dict[str, str]:
    found: dict[str, str] = {}
    finders = {TAX_NUMBER: find_tax_number, REGISTRATION_NUMBER: find_reg_number}
    for group in NUMBER_PAGE_GROUPS:
        for page in crawl.pages_of_types(group):
            for key, finder in finders.items():
                if key not in found:
                    number = finder(page.parsed_text)
                    if number:
                        found[key] = number
    return found


def _company_name(crawl: CrawlResult) -> str | None:
    for group in NAME_PAGE_GROUPS:
        for page in crawl.pages_of_types(group):
            matches = LEGAL_FORM_RE.findall(page.parsed_text)
            if matches:
                name = min(matches, key=len).strip()
                return name.split(NAME_SEPARATOR)[-1].strip() if NAME_SEPARATOR in name else name
    return None


def company_info(crawl: CrawlResult, config: EngineConfig) -> dict[str, str] | None:
    result = _numbers(crawl)
    name = _company_name(crawl)
    if name:
        result["company_name"] = name
    return result or None
