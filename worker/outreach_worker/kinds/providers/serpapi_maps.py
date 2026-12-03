from __future__ import annotations

import re
from typing import Any
from urllib.parse import quote, urlsplit

import httpx
from pydantic import Field, SecretStr

from ...handlers import JobControl, JobFailure
from ...models import ContractModel, Job
from ..enricher_context import Enricher, provider_config
from ..values import has_value, present
from .http_calls import call, json_object, provider_client, status_failure
from .plugin import ProviderPlugin, ProviderSettings

NAME = "serpapi_maps"
ENRICHER_KIND = "maps"
ENVIRONMENT = {"SERPAPI_KEY": "api_key"}
SERVICE = "serpapi"
DEFAULT_ZOOM = 13
SEARCH_URL = "https://serpapi.com/search.json"
TIMEOUT_SECONDS = 60
PAGE_SIZE = 20
MAX_RESULTS = 120
NO_RESULTS_ERROR = "Google hasn't returned any results"
MAPS_PLACE_URL = "https://www.google.com/maps/place/?q=place_id:"
_LL = re.compile(r"^@-?\d+(\.\d+)?,-?\d+(\.\d+)?,\d+(\.\d+)?[zm]$")
_PHONE_SEPARATORS = re.compile(r"[\s().\-/]")
_E164 = re.compile(r"^\+[1-9]\d{6,14}$")
PROFILE_HOSTS = {
    "facebook.com": "facebook",
    "fb.com": "facebook",
    "linkedin.com": "linkedin",
    "instagram.com": "other",
    "tiktok.com": "other",
    "youtube.com": "other",
    "twitter.com": "other",
    "x.com": "other",
    "business.site": "other",
    "sites.google.com": "other",
}


class MapsSettings(ProviderSettings):
    api_key: SecretStr


class MapsConfig(ContractModel):
    max_results: int = Field(default=PAGE_SIZE, ge=1, le=MAX_RESULTS)
    zoom: int = Field(default=DEFAULT_ZOOM, ge=3, le=21)
    hl: str | None = None
    country: str | None = None


class MapsPayload(ContractModel):
    query: str = Field(min_length=1)
    location: str | None = None


def maps_payload(job: Job) -> MapsPayload:
    query = str(job.payload.get("query") or "").strip()
    if not query:
        raise JobFailure("query_required", retry=False)
    location = str(job.payload.get("location") or "").strip()
    return MapsPayload(query=query, location=location or None)


def search_params(payload: MapsPayload, config: MapsConfig, start: int) -> dict[str, Any]:
    params: dict[str, Any] = {"engine": "google_maps", "type": "search", "q": payload.query, "start": start}
    if payload.location and _LL.fullmatch(payload.location):
        params["ll"] = payload.location
    elif payload.location:
        params |= {"location": payload.location, "z": config.zoom}
    if config.hl:
        params["hl"] = config.hl
    return params


def e164_phone(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    compact = _PHONE_SEPARATORS.sub("", value)
    return compact if _E164.fullmatch(compact) else None


def profile_kind(host: str) -> str | None:
    host = host.lower().removeprefix("www.").removeprefix("m.")
    for profile_host, kind in PROFILE_HOSTS.items():
        if host == profile_host or host.endswith(f".{profile_host}"):
            return kind
    return None


def website_presence(website: Any) -> dict[str, str] | None:
    if not isinstance(website, str):
        return None
    parts = urlsplit(website.strip())
    if parts.scheme not in ("http", "https") or not parts.hostname:
        return None
    return {"kind": profile_kind(parts.hostname) or "domain", "url": website.strip()}


def maps_presence(place_id: str) -> dict[str, str]:
    return {"kind": "maps", "identifier": place_id, "url": MAPS_PLACE_URL + quote(place_id, safe="")}


def place_key(place: dict[str, Any]) -> str:
    return str(place.get("place_id") or place.get("data_id") or f"{place.get('title')}|{place.get('address')}")


def company_of_place(place: dict[str, Any], country: str | None) -> dict[str, Any] | None:
    if not has_value(place.get("title")):
        return None
    values = {
        "name": str(place["title"]).strip(),
        "phone": e164_phone(place.get("phone")),
        "address": place.get("address"),
        "country": country,
    }
    presences = [
        presence
        for presence in (
            maps_presence(place["place_id"]) if has_value(place.get("place_id")) else None,
            website_presence(place.get("website")),
        )
        if presence is not None
    ]
    return {"values": present(values), "presences": presences}


class MapsSearch:
    def __init__(self, api_key: str, client: httpx.Client) -> None:
        self._api_key = api_key
        self._client = client

    @classmethod
    def from_settings(cls, settings: MapsSettings) -> MapsSearch:
        return cls(settings.api_key.get_secret_value(), provider_client(TIMEOUT_SECONDS))

    def __call__(self, job: Job, enricher: Enricher, control: JobControl) -> dict[str, Any]:
        config = provider_config(MapsConfig, enricher)
        payload = maps_payload(job)
        places: dict[str, dict[str, Any]] = {}
        start = 0
        while len(places) < config.max_results:
            control.raise_if_cancelled()
            page = self._page(search_params(payload, config, start))
            for place in page.get("local_results") or []:
                if isinstance(place, dict):
                    places.setdefault(place_key(place), place)
            if not page.get("local_results") or not (page.get("serpapi_pagination") or {}).get("next"):
                break
            start += PAGE_SIZE
        companies = [company_of_place(place, config.country) for place in list(places.values())[: config.max_results]]
        return {"companies": [company for company in companies if company is not None]}

    def _page(self, params: dict[str, Any]) -> dict[str, Any]:
        response = call(self._client, SERVICE, "GET", SEARCH_URL, params=params | {"api_key": self._api_key})
        if not response.is_success:
            raise status_failure(SERVICE, response.status_code)
        page = json_object(response, SERVICE)
        error = page.get("error")
        if error and not page.get("local_results") and not str(error).startswith(NO_RESULTS_ERROR):
            raise JobFailure(f"{SERVICE}_search_failed", retry=False)
        return page


PLUGIN = ProviderPlugin(NAME, ENRICHER_KIND, MapsSettings, ENVIRONMENT, MapsSearch.from_settings)
