from intel_framework import Check, single_extract

from .contacts import contact_extracts
from .page_content import page_content
from .social_links import social_links

CORE_CHECKS: dict[str, Check] = {
    "contacts": Check(extract_keys=("contacts", "generic_contacts"), extract=contact_extracts),
    "page_content": single_extract("page_content", page_content),
    "social_links": single_extract("social_links", social_links),
}
