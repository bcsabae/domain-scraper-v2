from crawl_engine.facts import map_facts

EXTRACTS = {
    "hu.company_info": {"tax_number": "12345676-2-42", "registration_number": "01-09-123456"},
    "webshop.engine": "shoprenter",
    "hu.phones": [{"phone": "+3612345678", "page_url": "https://x/"}],
    "contacts": [{"email": "anna@shop.hu", "page_url": "https://x/"}],
}


def test_dotted_paths_map_extracts_to_fields():
    mapping = {
        "tax_no": "hu.company_info.tax_number",
        "webshop_engine": "webshop.engine",
        "phone": "hu.phones.0.phone",
        "email": "contacts.0.email",
    }
    assert map_facts(mapping, EXTRACTS) == {
        "tax_no": "12345676-2-42",
        "webshop_engine": "shoprenter",
        "phone": "+3612345678",
        "email": "anna@shop.hu",
    }


def test_missing_paths_emit_nothing():
    mapping = {
        "legal_name": "hu.company_info.company_name",
        "x": "absent",
        "y": "webshop.engine.deeper",
        "z": "hu.phones.5.phone",
        "w": "hu.phones.first",
        "v": "hu",
        "u": "hu.company",
    }
    assert map_facts(mapping, EXTRACTS) == {}


def test_whole_objects_can_be_mapped():
    assert map_facts({"company": "hu.company_info"}, EXTRACTS) == {"company": EXTRACTS["hu.company_info"]}


def test_the_longest_matching_extract_key_wins():
    extracts = {"hu": {"company_info": {"tax_number": "outer"}}, "hu.company_info": {"tax_number": "inner"}}
    assert map_facts({"tax_no": "hu.company_info.tax_number"}, extracts) == {"tax_no": "inner"}


def test_a_shorter_key_is_used_when_the_longer_one_lacks_the_path():
    extracts = {"hu": {"company_info": {"tax_number": "outer"}}, "hu.company_info": {"other": "inner"}}
    assert map_facts({"tax_no": "hu.company_info.tax_number"}, extracts) == {"tax_no": "outer"}
