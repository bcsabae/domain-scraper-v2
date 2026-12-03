from __future__ import annotations

from pathlib import Path
from urllib.parse import quote_plus

import httpx
import pytest
import respx

from outreach_worker.handlers import JobCancelled, JobFailure
from outreach_worker.kinds.enrich import enrich_handler
from outreach_worker.redaction import MASK
from tests.kind_fakes import HandlerApi, handler_control
from tests.provider_fakes import PROVIDER_ENVIRONMENT, enricher, provider_settings
from tests.worker_fakes import make_job

SEARCH_URL = "https://serpapi.com/search.json"
CONFIG = {"provider": "serpapi_maps", "max_results": 60, "hl": "hu", "country": "HU"}


def place(number: int, **overrides) -> dict:
    values = {
        "position": number,
        "title": f"Építőanyag Kereskedés {number}",
        "place_id": f"ChIJ{number:04d}abcdEFGH",
        "data_id": f"0x4741d9:0x{number:04x}",
        "gps_coordinates": {"latitude": 47.64, "longitude": 19.03},
        "rating": 4.6,
        "reviews": 120,
        "type": "Építőanyag-kereskedés",
        "types": ["Építőanyag-kereskedés"],
        "address": f"Budapest, Fő utca {number}., 1011",
        "phone": "+36 1 234 5678",
        "website": f"https://www.epito{number}.hu/",
    }
    return values | overrides


def page(places: list[dict], has_next: bool) -> httpx.Response:
    body = {
        "search_metadata": {"id": "6750", "status": "Success"},
        "search_parameters": {"engine": "google_maps", "type": "search"},
        "local_results": places,
    }
    if has_next:
        body["serpapi_pagination"] = {"next": "https://serpapi.com/search.json?engine=google_maps&start=20"}
    return httpx.Response(200, json=body)


def maps_job(payload: dict, config: dict = CONFIG):
    return make_job("enrich", payload=payload, context={"enricher": enricher("maps", config, [])})


def run(job, tmp_path: Path) -> dict:
    return enrich_handler(provider_settings())(job, handler_control(HandlerApi(), tmp_path))


def failure_of(job, tmp_path: Path) -> JobFailure:
    with pytest.raises(JobFailure) as raised:
        run(job, tmp_path)
    return raised.value


@respx.mock
def test_results_become_companies_with_presences(tmp_path: Path) -> None:
    route = respx.get(SEARCH_URL).mock(return_value=page([place(1)], has_next=False))
    result = run(maps_job({"query": "építőanyag", "location": "@47.6411421,19.0297377,13.91z"}), tmp_path)
    params = route.calls.last.request.url.params
    assert dict(params) == {
        "engine": "google_maps",
        "type": "search",
        "q": "építőanyag",
        "ll": "@47.6411421,19.0297377,13.91z",
        "start": "0",
        "hl": "hu",
        "api_key": PROVIDER_ENVIRONMENT["SERPAPI_KEY"],
    }
    assert result == {
        "companies": [
            {
                "values": {
                    "name": "Építőanyag Kereskedés 1",
                    "phone": "+3612345678",
                    "address": "Budapest, Fő utca 1., 1011",
                    "country": "HU",
                },
                "presences": [
                    {
                        "kind": "maps",
                        "identifier": "ChIJ0001abcdEFGH",
                        "url": "https://www.google.com/maps/place/?q=place_id:ChIJ0001abcdEFGH",
                    },
                    {"kind": "domain", "url": "https://www.epito1.hu/"},
                ],
            }
        ]
    }


@respx.mock
def test_text_location_uses_location_and_zoom(tmp_path: Path) -> None:
    route = respx.get(SEARCH_URL).mock(return_value=page([], has_next=False))
    assert run(maps_job({"query": "csempe", "location": "Budapest, Hungary"}), tmp_path) == {"companies": []}
    params = route.calls.last.request.url.params
    assert (params["location"], params["z"], "ll" in params) == ("Budapest, Hungary", "13", False)


@respx.mock
def test_paginates_by_twenty_up_to_the_limit_without_duplicates(tmp_path: Path) -> None:
    route = respx.get(SEARCH_URL)
    route.side_effect = [
        page([place(n) for n in range(1, 21)], has_next=True),
        page([place(20)] + [place(n) for n in range(21, 40)], has_next=True),
        page([place(n) for n in range(40, 60)], has_next=True),
    ]
    result = run(maps_job({"query": "csempe"}, CONFIG | {"max_results": 45}), tmp_path)
    assert [call.request.url.params["start"] for call in route.calls] == ["0", "20", "40"]
    names = [company["values"]["name"] for company in result["companies"]]
    assert len(names) == 45 == len(set(names))


@respx.mock
def test_stops_when_there_is_no_next_page(tmp_path: Path) -> None:
    route = respx.get(SEARCH_URL).mock(return_value=page([place(1), place(2)], has_next=False))
    assert len(run(maps_job({"query": "csempe"}), tmp_path)["companies"]) == 2
    assert route.call_count == 1


@respx.mock
def test_phone_must_be_e164_and_bad_websites_are_skipped(tmp_path: Path) -> None:
    places = [
        place(1, phone="(06 1) 234 5678", website=None),
        place(2, phone=None, website="ftp://files.example.hu", address=""),
        place(3, title=" "),
        place(4, place_id=None, website="https://www.facebook.com/epito4"),
        place(5, website="https://hu.linkedin.com/company/epito5"),
    ]
    respx.get(SEARCH_URL).mock(return_value=page(places, has_next=False))
    companies = run(maps_job({"query": "csempe"}), tmp_path)["companies"]
    assert [company["values"] for company in companies[:2]] == [
        {"name": "Építőanyag Kereskedés 1", "address": "Budapest, Fő utca 1., 1011", "country": "HU"},
        {"name": "Építőanyag Kereskedés 2", "country": "HU"},
    ]
    assert [presence["kind"] for presence in companies[0]["presences"]] == ["maps"]
    assert [presence["kind"] for presence in companies[1]["presences"]] == ["maps"]
    assert companies[2]["presences"] == [{"kind": "facebook", "url": "https://www.facebook.com/epito4"}]
    assert [presence["kind"] for presence in companies[3]["presences"]] == ["maps", "linkedin"]


@respx.mock
def test_no_results_answer_is_an_empty_search(tmp_path: Path) -> None:
    respx.get(SEARCH_URL).mock(
        return_value=httpx.Response(200, json={"error": "Google hasn't returned any results for this query."})
    )
    assert run(maps_job({"query": "nincs ilyen"}), tmp_path) == {"companies": []}


@respx.mock
def test_other_search_errors_fail(tmp_path: Path) -> None:
    respx.get(SEARCH_URL).mock(return_value=httpx.Response(200, json={"error": "Unsupported `location` parameter."}))
    failure = failure_of(maps_job({"query": "csempe", "location": "Nowhere"}), tmp_path)
    assert (failure.reason, failure.retry) == ("serpapi_search_failed", False)


@pytest.mark.parametrize(
    ("status", "reason", "retry"),
    [
        (429, "serpapi_unavailable: http 429", True),
        (500, "serpapi_unavailable: http 500", True),
        (401, "serpapi_auth_rejected: http 401", False),
        (400, "serpapi_request_rejected: http 400", False),
    ],
)
@respx.mock
def test_http_errors(tmp_path: Path, status: int, reason: str, retry: bool) -> None:
    respx.get(SEARCH_URL).mock(return_value=httpx.Response(status, json={"error": "Invalid API key."}))
    failure = failure_of(maps_job({"query": "csempe"}), tmp_path)
    assert (failure.reason, failure.retry) == (reason, retry)


def test_query_is_required(tmp_path: Path) -> None:
    failure = failure_of(maps_job({"query": "  "}), tmp_path)
    assert (failure.reason, failure.retry) == ("query_required", False)


def test_invalid_config_fails(tmp_path: Path) -> None:
    failure = failure_of(maps_job({"query": "csempe"}, CONFIG | {"max_results": 500}), tmp_path)
    assert (failure.reason, failure.retry) == ("invalid_enricher_config: max_results", False)


@respx.mock
def test_cancelled_job_stops_paging(tmp_path: Path) -> None:
    route = respx.get(SEARCH_URL).mock(return_value=page([place(1)], has_next=True))
    control = handler_control(HandlerApi(), tmp_path)
    control.cancelled.set()
    with pytest.raises(JobCancelled):
        enrich_handler(provider_settings())(maps_job({"query": "csempe"}), control)
    assert not route.called


@respx.mock
def test_failure_text_never_carries_the_api_key(tmp_path: Path) -> None:
    key = PROVIDER_ENVIRONMENT["SERPAPI_KEY"]
    url = f"{SEARCH_URL}?engine=google_maps&api_key={quote_plus(key)}"
    respx.get(SEARCH_URL).mock(side_effect=RuntimeError(f"Client error for url '{url}'"))
    failure = failure_of(maps_job({"query": "csempe"}), tmp_path)
    assert key not in failure.reason and quote_plus(key) not in failure.reason
    assert failure.reason.endswith(f"api_key={MASK}'")
