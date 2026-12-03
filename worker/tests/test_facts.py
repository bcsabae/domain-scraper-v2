from intel_framework.facts import map_facts

EXTRACTS = {
    "company_info": {"tax_number": "12345676-2-42", "registration_number": "01-09-123456"},
    "webshop_engine": "shoprenter",
    "phones": [{"phone": "+3612345678", "page_url": "https://x/"}],
}


def test_dotted_paths_map_extracts_to_fields():
    mapping = {"tax_no": "company_info.tax_number", "webshop_engine": "webshop_engine", "phone": "phones.0.phone"}
    assert map_facts(mapping, EXTRACTS) == {
        "tax_no": "12345676-2-42",
        "webshop_engine": "shoprenter",
        "phone": "+3612345678",
    }


def test_missing_paths_emit_nothing():
    mapping = {
        "legal_name": "company_info.company_name",
        "x": "absent",
        "y": "webshop_engine.deeper",
        "z": "phones.5.phone",
        "w": "phones.first",
    }
    assert map_facts(mapping, EXTRACTS) == {}


def test_whole_objects_can_be_mapped():
    assert map_facts({"company": "company_info"}, EXTRACTS) == {"company": EXTRACTS["company_info"]}
