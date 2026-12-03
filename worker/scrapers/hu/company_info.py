import re

from intel_framework import CrawlResult, EngineConfig

_TAX_RE = re.compile(r"(?<!\d)(\d{8})[-\s]?(\d)[-\s]?(\d{2})(?!\d)")
_REG_RE = re.compile(r"(?<!\d)(\d{2})-(\d{2})-(\d{6})(?!\d)")

_TAX_VAT_CODES = {"1", "2", "3", "4", "5"}
_TAX_AREA_CODES = (
    {f"{n:02d}" for n in range(2, 21)} | {f"{n:02d}" for n in range(22, 41)} | {"41", "42", "43", "44", "51"}
)
_TAX_CHECK_WEIGHTS = (9, 7, 3, 1, 9, 7, 3)

_REG_COURTS = {f"{n:02d}" for n in range(1, 21)}
_REG_FORMS = {f"{n:02d}" for n in range(1, 24)}

_LEGAL_FORM_RE = re.compile(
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

_UNCLASSIFIED = ("other", "product")
_SOURCE_PAGE_GROUPS = (("imprint",), ("about",), ("privacy",), ("terms",), _UNCLASSIFIED)
_NUMBER_PAGE_GROUPS = (("imprint",), ("terms",), ("privacy",), ("about",), ("contact",), ("home",), _UNCLASSIFIED)


def valid_tax_number(base: str, vat: str, area: str) -> bool:
    if base == "00000000" or vat not in _TAX_VAT_CODES or area not in _TAX_AREA_CODES:
        return False
    total = sum(int(d) * w for d, w in zip(base, _TAX_CHECK_WEIGHTS, strict=False))
    return (10 - total % 10) % 10 == int(base[7])


def valid_reg_number(court: str, form: str, serial: str) -> bool:
    return court in _REG_COURTS and form in _REG_FORMS and serial != "000000"


def find_tax_number(text: str) -> str | None:
    for match in _TAX_RE.finditer(text):
        if valid_tax_number(*match.groups()):
            return "-".join(match.groups())
    return None


def find_reg_number(text: str) -> str | None:
    for match in _REG_RE.finditer(text):
        if valid_reg_number(*match.groups()):
            return "-".join(match.groups())
    return None


def _numbers(crawl: CrawlResult) -> dict[str, str]:
    found: dict[str, str] = {}
    finders = {"tax_number": find_tax_number, "registration_number": find_reg_number}
    for group in _NUMBER_PAGE_GROUPS:
        for page in crawl.pages_of_types(group):
            for key, finder in finders.items():
                if key not in found:
                    number = finder(page.parsed_text)
                    if number:
                        found[key] = number
    return found


def _company_name(crawl: CrawlResult) -> str | None:
    for group in _SOURCE_PAGE_GROUPS:
        for page in crawl.pages_of_types(group):
            matches = _LEGAL_FORM_RE.findall(page.parsed_text)
            if matches:
                name = min(matches, key=len).strip()
                return name.split(":")[-1].strip() if ":" in name else name
    return None


def company_info(crawl: CrawlResult, config: EngineConfig) -> dict | None:
    result = _numbers(crawl)
    name = _company_name(crawl)
    if name:
        result["company_name"] = name
    return result or None
