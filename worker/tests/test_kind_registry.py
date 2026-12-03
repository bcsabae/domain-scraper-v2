from __future__ import annotations

import base64
from pathlib import Path

import httpx
import pytest
import respx

from outreach_worker.environment import SettingsError
from outreach_worker.errors import Invalid
from outreach_worker.handlers import JobFailure
from outreach_worker.kinds.registry import registry_handler
from tests.kind_fakes import handler_control
from tests.provider_fakes import PROVIDER_ENVIRONMENT, enricher, provider_setup
from tests.worker_fakes import FakeApi, make_job

LOOKUP_URL = f"{PROVIDER_ENVIRONMENT['BESZAMOLO_URL']}/lookup"
PACK_CONFIG = {
    "provider": "hu_beszamolo",
    "lookup_order": ["reg", "tax"],
    "tax_number_digits": 8,
    "field_map": {
        "CompanyName": "legal_name",
        "CEO": "ceo_name",
        "Sales": "revenue",
        "Profit": "profit",
        "EmployeesNum": "employees",
        "DisclosureYear": "financial_year",
    },
}
PACK_WRITES = ["legal_name", "ceo_name", "revenue", "profit", "employees", "financial_year"]
COMPANY = {"name": "Astromedic", "country": "HU", "reg_no": "07-09-015197", "tax_no": "14464267-2-07"}
REGISTRY_ANSWER = {
    "CompanyName": "ASTROMEDIC Kereskedelmi és Szolgáltató Korlátolt Felelősségű Társaság",
    "DisclosurePeriod": "2025.01.01. - 2025.12.31.",
    "EmployeesNum": "6",
    "EmployeesNumLastYear": "5",
    "Sales": 1094804,
    "SalesLastYear": 990311,
    "Profit": 51234,
    "ProfitLastYear": -1200,
    "BalanceTotal": 812345,
    "BalanceTotalLastYear": 700100,
    "CEO": "Kovács Béla",
    "RegistrationNumber": "07-09-015197",
    "TaxNumber": "14464267-2-07",
    "CompanyAddress": "8000 Székesfehérvár, Fő utca 1.",
    "CompanyBasedDate": "2001.03.12.",
    "DisclosureYear": 2025,
}
EXPECTED_VALUES = {
    "legal_name": "ASTROMEDIC Kereskedelmi és Szolgáltató Korlátolt Felelősségű Társaság",
    "ceo_name": "Kovács Béla",
    "revenue": 1094804,
    "profit": 51234,
    "employees": 6,
    "financial_year": 2025,
}


def registry_job(company=COMPANY, config=PACK_CONFIG, writes=PACK_WRITES, cache=None):
    context = {"enricher": enricher("registry", config, writes), "company": company, "registry_cache": cache}
    return make_job("registry", context=context)


def run(job, tmp_path: Path) -> tuple[dict, FakeApi]:
    api = FakeApi()
    result = registry_handler(provider_setup())(job, handler_control(api, tmp_path))
    return result, api


def saved_data(api: FakeApi) -> dict:
    [(name, args)] = api.args_of("rpc")
    assert name == "save_registry_result"
    assert args["p_worker"] == "holder:1"
    return args["p_data"]


def failure_of(job, tmp_path: Path) -> tuple[JobFailure, FakeApi]:
    api = FakeApi()
    with pytest.raises(JobFailure) as raised:
        registry_handler(provider_setup())(job, handler_control(api, tmp_path))
    return raised.value, api


@respx.mock
def test_reg_lookup_saves_mapped_values_limited_to_writes(tmp_path: Path) -> None:
    route = respx.get(LOOKUP_URL).mock(return_value=httpx.Response(200, json=REGISTRY_ANSWER))
    result, api = run(registry_job(), tmp_path)
    request = route.calls.last.request
    assert request.url.params["reg"] == "07-09-015197"
    credentials = f"{PROVIDER_ENVIRONMENT['BESZAMOLO_USER']}:{PROVIDER_ENVIRONMENT['BESZAMOLO_PASSWORD']}"
    assert request.headers["Authorization"] == "Basic " + base64.b64encode(credentials.encode()).decode()
    assert saved_data(api) == {
        "country": "HU",
        "source_url": "https://e-beszamolo.im.gov.hu",
        "tax_no": "14464267-2-07",
        "reg_no": "07-09-015197",
        "record": REGISTRY_ANSWER,
        "cache_keys": {"reg": "07-09-015197"},
        "values": EXPECTED_VALUES,
    }
    assert result == {"source": "registry", "fields": sorted(EXPECTED_VALUES)}


UNSTATED_NUMBERS = {
    key: value for key, value in REGISTRY_ANSWER.items() if key not in ("RegistrationNumber", "TaxNumber")
}


def test_the_basic_auth_header_of_the_registry_is_masked() -> None:
    setup = provider_setup()
    registry_handler(setup)
    credentials = f"{PROVIDER_ENVIRONMENT['BESZAMOLO_USER']}:{PROVIDER_ENVIRONMENT['BESZAMOLO_PASSWORD']}"
    header = "Basic " + base64.b64encode(credentials.encode()).decode()
    assert setup.redactor.redact(f"sent {header}") == "sent Basic ***"


@respx.mock
def test_a_reg_miss_then_tax_hit_caches_only_under_the_tax_number(tmp_path: Path) -> None:
    route = respx.get(LOOKUP_URL)
    route.side_effect = [httpx.Response(404), httpx.Response(200, json=UNSTATED_NUMBERS)]
    company = COMPANY | {"reg_no": "01-09-999999"}
    _, api = run(registry_job(company=company), tmp_path)
    data = saved_data(api)
    assert data["cache_keys"] == {"tax": "14464267-2-07"}
    assert (data["tax_no"], data["reg_no"]) == ("14464267-2-07", "01-09-999999")


@respx.mock
def test_numbers_the_record_states_are_never_cache_keys(tmp_path: Path) -> None:
    route = respx.get(LOOKUP_URL)
    route.side_effect = [
        httpx.Response(404),
        httpx.Response(200, json=REGISTRY_ANSWER | {"TaxNumber": " 14464267-2-07 "}),
    ]
    _, api = run(registry_job(company=COMPANY | {"reg_no": "01-09-999999", "tax_no": "14464267 2 07"}), tmp_path)
    assert saved_data(api)["cache_keys"] == {"tax": "14464267 2 07"}


@respx.mock
def test_a_reg_hit_without_stated_numbers_caches_under_the_company_reg_number(tmp_path: Path) -> None:
    respx.get(LOOKUP_URL).mock(return_value=httpx.Response(200, json=UNSTATED_NUMBERS))
    _, api = run(registry_job(), tmp_path)
    assert saved_data(api)["cache_keys"] == {"reg": "07-09-015197"}


@pytest.mark.parametrize("status", [404, 422])
@respx.mock
def test_falls_back_from_reg_to_first_tax_digits(tmp_path: Path, status: int) -> None:
    route = respx.get(LOOKUP_URL)
    route.side_effect = [httpx.Response(status, json={"error": "not found"}), httpx.Response(200, json=REGISTRY_ANSWER)]
    run(registry_job(), tmp_path)
    assert [dict(call.request.url.params) for call in route.calls] == [{"reg": "07-09-015197"}, {"tax": "14464267"}]


@respx.mock
def test_tax_only_company_is_looked_up_by_tax_and_keeps_its_own_tax_number(tmp_path: Path) -> None:
    route = respx.get(LOOKUP_URL).mock(return_value=httpx.Response(200, json=REGISTRY_ANSWER))
    company = {"name": "Kerfu", "tax_no": "14464267-2-07"}
    run_result, api = run(registry_job(company=company), tmp_path)
    assert dict(route.calls.last.request.url.params) == {"tax": "14464267"}
    data = saved_data(api)
    assert data["tax_no"] == "14464267-2-07"
    assert data["reg_no"] == "07-09-015197"
    assert run_result["source"] == "registry"


@respx.mock
def test_empty_result_after_all_lookups_fails_without_saving(tmp_path: Path) -> None:
    respx.get(LOOKUP_URL).mock(return_value=httpx.Response(404, json={"error": "not found"}))
    failure, api = failure_of(registry_job(), tmp_path)
    assert (failure.reason, failure.retry) == ("registry_result_empty", False)
    assert api.named("rpc") == []


@respx.mock
def test_answer_without_mapped_values_counts_as_empty(tmp_path: Path) -> None:
    blank = dict.fromkeys(REGISTRY_ANSWER)
    route = respx.get(LOOKUP_URL).mock(return_value=httpx.Response(200, json=blank))
    failure, api = failure_of(registry_job(), tmp_path)
    assert (failure.reason, failure.retry) == ("registry_result_empty", False)
    assert len(route.calls) == 2
    assert api.named("rpc") == []


@respx.mock
def test_values_outside_writes_are_dropped_and_none_left_is_empty(tmp_path: Path) -> None:
    respx.get(LOOKUP_URL).mock(return_value=httpx.Response(200, json=REGISTRY_ANSWER))
    result, api = run(registry_job(writes=["ceo_name"]), tmp_path)
    assert saved_data(api)["values"] == {"ceo_name": "Kovács Béla"}
    assert result["fields"] == ["ceo_name"]
    failure, api = failure_of(registry_job(writes=["webshop_engine"]), tmp_path)
    assert failure.reason == "registry_result_empty"
    assert api.named("rpc") == []


@pytest.mark.parametrize("status", [502, 504, 429, 500])
@respx.mock
def test_upstream_errors_on_every_lookup_retry(tmp_path: Path, status: int) -> None:
    route = respx.get(LOOKUP_URL)
    route.side_effect = [httpx.Response(status), httpx.Response(404)]
    failure, api = failure_of(registry_job(), tmp_path)
    assert (failure.reason, failure.retry) == (f"registry_unavailable: http {status}", True)
    assert api.named("rpc") == []


@respx.mock
def test_upstream_error_on_reg_still_falls_back_to_tax(tmp_path: Path) -> None:
    route = respx.get(LOOKUP_URL)
    route.side_effect = [httpx.Response(502), httpx.Response(200, json=REGISTRY_ANSWER)]
    _, api = run(registry_job(), tmp_path)
    assert saved_data(api)["values"] == EXPECTED_VALUES


@respx.mock
def test_rejected_credentials_fail_at_once(tmp_path: Path) -> None:
    route = respx.get(LOOKUP_URL).mock(return_value=httpx.Response(401))
    failure, _ = failure_of(registry_job(), tmp_path)
    assert (failure.reason, failure.retry) == ("registry_auth_rejected: http 401", False)
    assert len(route.calls) == 1


@respx.mock
def test_timeout_retries(tmp_path: Path) -> None:
    respx.get(LOOKUP_URL).mock(side_effect=httpx.ReadTimeout("slow"))
    failure, _ = failure_of(registry_job(), tmp_path)
    assert (failure.reason, failure.retry) == ("registry_unreachable: ReadTimeout", True)


@respx.mock
def test_cached_raw_record_is_mapped_per_job_and_saved_without_a_record(tmp_path: Path) -> None:
    route = respx.get(LOOKUP_URL)
    company = {"name": "Astromedic", "country": "HU", "tax_no": "14464267-2-07"}
    result, api = run(registry_job(company=company, writes=["ceo_name", "employees"], cache=REGISTRY_ANSWER), tmp_path)
    assert not route.called
    assert saved_data(api) == {
        "country": "HU",
        "source_url": "https://e-beszamolo.im.gov.hu",
        "tax_no": "14464267-2-07",
        "reg_no": "07-09-015197",
        "values": {"ceo_name": "Kovács Béla", "employees": 6},
    }
    assert result == {"source": "cache", "fields": ["ceo_name", "employees"]}


@respx.mock
def test_a_refused_save_fails_without_retry(tmp_path: Path) -> None:
    respx.get(LOOKUP_URL).mock(return_value=httpx.Response(200, json=REGISTRY_ANSWER))
    api = FakeApi(rpc_results={"save_registry_result": Invalid("field_not_writable", "revenue")})
    with pytest.raises(JobFailure) as raised:
        registry_handler(provider_setup())(registry_job(), handler_control(api, tmp_path))
    assert (raised.value.reason, raised.value.retry) == ("field_not_writable: revenue", False)


def test_a_provider_of_another_enricher_kind_is_refused(tmp_path: Path) -> None:
    context = {"enricher": enricher("ai_prompt", PACK_CONFIG, PACK_WRITES), "company": COMPANY}
    job = make_job("registry", context=context)
    failure, api = failure_of(job, tmp_path)
    assert (failure.reason, failure.retry) == ("provider_kind_mismatch: hu_beszamolo serves registry", False)
    assert api.calls == []


def test_company_without_numbers_fails(tmp_path: Path) -> None:
    failure, _ = failure_of(registry_job(company={"name": "No numbers", "tax_no": "1234"}), tmp_path)
    assert (failure.reason, failure.retry) == ("registry_identifier_missing", False)


def test_unknown_provider_and_invalid_config_fail_without_retry(tmp_path: Path) -> None:
    failure, _ = failure_of(registry_job(config={"provider": "other_registry"}), tmp_path)
    assert (failure.reason, failure.retry) == ("provider_not_configured: other_registry", False)
    failure, _ = failure_of(registry_job(config={"provider": "hu_beszamolo", "lookup_order": ["vat"]}), tmp_path)
    assert (failure.reason, failure.retry) == (
        "invalid_enricher_config: lookup_order.0: Input should be 'reg' or 'tax'; field_map: Field required",
        False,
    )


def test_missing_enricher_fails(tmp_path: Path) -> None:
    failure, _ = failure_of(make_job("registry", context={"enricher": None}), tmp_path)
    assert (failure.reason, failure.retry) == ("enricher_not_found", False)


def test_factory_needs_the_registry_settings() -> None:
    with pytest.raises(SettingsError, match="BESZAMOLO_URL, BESZAMOLO_PASSWORD"):
        registry_handler(provider_setup(BESZAMOLO_URL="", BESZAMOLO_PASSWORD=""))
    with pytest.raises(SettingsError, match="BESZAMOLO_PASSWORD, BESZAMOLO_URL, BESZAMOLO_USER"):
        registry_handler(provider_setup(BESZAMOLO_URL="", BESZAMOLO_USER="", BESZAMOLO_PASSWORD=""))


@respx.mock
def test_a_cached_record_without_mapped_values_is_looked_up_again(tmp_path: Path) -> None:
    route = respx.get(LOOKUP_URL).mock(return_value=httpx.Response(200, json=REGISTRY_ANSWER))
    result, api = run(registry_job(cache={"country": "HU", "values": {"legal_name": "Old"}}), tmp_path)
    assert route.called
    assert saved_data(api)["record"] == REGISTRY_ANSWER
    assert result["source"] == "registry"
