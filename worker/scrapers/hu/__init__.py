from intel_framework import Check, single_extract

from .company_info import company_info
from .phones import phones

HU_CHECKS: dict[str, Check] = {
    "company_info": single_extract("company_info", company_info),
    "phones": single_extract("phones", phones),
}
