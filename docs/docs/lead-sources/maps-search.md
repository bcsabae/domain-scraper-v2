---
title: "Maps search"
sidebar_position: 2
description: "Find local businesses on Google Maps with the maps_search RPC, optionally straight into a campaign."
---

# Maps search

:::tip TL;DR
Call `maps_search` with a keyword, a place and optionally a campaign; the worker searches Google Maps and turns every result into a company (reusing ones you already have) and, with a campaign, into a lead.
:::

## When you need this

When you build a list of local businesses to contact: "webshop Budapest", "dentist Debrecen", "bakery Pécs". It is the fastest way to fill a campaign with fresh companies that have a phone number, an address and usually a website to crawl.

### Before the first search

- [ ] The workspace has an **enabled Maps enricher** (the provider and its settings, such as how many results to fetch), saved once with `save_enricher`; see [Configure it](#configure-it) and [Maps enricher](../crawling-enrichment/maps-enricher.md).
- [ ] The worker has a SerpAPI key: `SERPAPI_KEY` in `worker/.env`, then restart the worker container (`docker compose up -d worker`). The search runs through SerpAPI's Google Maps engine.
- [ ] The worker runs `enrich` jobs: `WORKER_KINDS` in `worker/.env` includes `enrich` (the example file has only `crawl`). See [Jobs and the worker](../events-automation/jobs-worker.md).
- [ ] If you search into a campaign: the campaign is not finished or archived, and its pipeline has an open first stage.

## How it works

```mermaid
sequenceDiagram
  participant You
  participant API as api_v1
  participant W as Worker (Docker)
  participant G as Google Maps (SerpAPI)
  You->>API: maps_search(query, location, campaign)
  API-->>You: job id (enrich job queued)
  W->>API: claims the job
  W->>G: search, page by page (20 per page)
  G-->>W: places
  W->>API: completes the job with the companies
  API->>API: upsert each company (dedup)<br/>enroll into the campaign<br/>queue crawls
```

1. `maps_search` checks the input and queues one `enrich` job for the first enabled Maps enricher. It returns the job id at once; the search itself runs in the background.
2. The worker searches Google Maps, page by page, until it has the enricher's `max_results` (default 20, at most 120) or Google has no more results.
3. For every place it builds a company:

   | From Maps | Becomes |
   |---|---|
   | Title | `name` |
   | Phone | `phone`, only if it is already in international format (`+36…`); other formats are dropped |
   | Address | `address` |
   | The enricher's `country` setting | the company's `country` |
   | Place id | a `maps` presence (a link to the Google Maps place) |
   | Website | a `domain` presence; a Facebook or LinkedIn page becomes a `facebook` / `linkedin` presence, Instagram, YouTube and similar become `other` |

4. When the job completes, each company goes through the same dedup as every other source (tax number, registration number, then any presence: the same website or the same Maps place). Known companies are reused; new ones are created with `source` = `maps search` and start their `on_create` enrichers.
5. If you gave a campaign, every company (new or reused) is enrolled into it with lead `source` = `maps search`. The qualification rules sort it at once. If none of the company's websites has ever been crawled (with any outcome), a crawl is queued for each of its website domains; a company crawled before gets no new crawl. See [Lead sources](overview.md) for that shared flow.

Values from Maps are stored as `crawl` facts, the lowest priority. On a company you already have, they never beat a value you typed, a registry value or an AI value; they only win where nothing better exists.

## Configure it

The search itself takes three arguments. Everything else (provider, number of results, language, country) lives in the Maps enricher, saved once with `save_enricher`:

```http
POST /rest/v1/rpc/save_enricher
Content-Profile: api_v1
Content-Type: application/json

{
  "p_values": {
    "kind": "maps",
    "name": "Google Maps",
    "config": { "provider": "serpapi_maps", "max_results": 60, "hl": "hu", "country": "HU" }
  }
}
```

`trigger` defaults to `manual` and `enabled` to `true`, which is what a Maps enricher needs: it runs only when you call `maps_search`. The `config` on its own:

```json
{
  "kind": "maps",
  "name": "Google Maps",
  "config": {
    "provider": "serpapi_maps",
    "max_results": 60,
    "hl": "hu",
    "country": "HU"
  }
}
```

See [Maps enricher](../crawling-enrichment/maps-enricher.md) for every key. Write `country` as two upper-case letters (`HU`, not `hu` or `Hungary`): it is not checked when you save the enricher, and a wrong value makes every search fail with `invalid_country` when its results are saved. The arguments of the search:

| Argument | Meaning | Default |
|---|---|---|
| `p_query` | What to search for, as you would type it into Google Maps (`webshop`, `fogorvos`, `bakery`). Required. | — |
| `p_location` | Where. Either a place name (`Budapest`, `Pécs, Hungary`) or exact coordinates in Google's form `@47.4979,19.0402,14z` (latitude, longitude, zoom). | none: Google decides |
| `p_campaign_id` | The campaign every result joins. | none: companies are only created |

## Do it with the API

Start a search:

```http
POST /rest/v1/rpc/maps_search
Content-Profile: api_v1
Content-Type: application/json

{
  "p_query": "webshop",
  "p_location": "Budapest",
  "p_campaign_id": "3f1c9a2e-5b7d-4e8a-9c21-6d0f4b8a7e15"
}
```

It returns the id of the queued job:

```json
"9b2e4c71-0d3a-4f6e-8a51-2c7e9f0b1d44"
```

Errors you can get:

| Error | Meaning |
|---|---|
| `query_required` | `p_query` is empty. |
| `campaign_not_found` | The campaign does not exist in this workspace. (A finished or archived campaign is accepted here; see the warning below.) |
| `maps_enricher_missing` | The workspace has no enabled Maps enricher. Create one first. |
| `maps_search_already_queued` | The same query, location and campaign is already queued or running. Wait for it; once it is done you can run it again. |

### Follow the job

The search is a normal job in the [job queue](../events-automation/jobs-worker.md). Read it by id:

```http
GET /rest/v1/jobs?id=eq.9b2e4c71-0d3a-4f6e-8a51-2c7e9f0b1d44&select=status,attempts,last_error,payload,result
Accept-Profile: api_v1
```

```json
[
  {
    "status": "done",
    "attempts": 1,
    "last_error": null,
    "payload": { "query": "webshop", "location": "Budapest", "campaign_id": "3f1c9a2e-5b7d-4e8a-9c21-6d0f4b8a7e15" },
    "result": {
      "companies": [
        {
          "values": { "name": "Example Shop Kft.", "phone": "+3612345678", "address": "Budapest, Példa u. 1, 1111", "country": "HU" },
          "presences": [
            { "kind": "maps", "identifier": "ChIJxxxxxxxxxxxxxxxx", "url": "https://www.google.com/maps/place/?q=place_id:ChIJxxxxxxxxxxxxxxxx" },
            { "kind": "domain", "url": "https://exampleshop.hu/" }
          ]
        }
      ]
    }
  }
]
```

`status` goes `queued` → `running` → `done`. A permanent error (bad config, `campaign_closed`, `invalid_country`) makes it `failed`. A temporary error (provider down, network) puts it back to `queued` with the reason in `last_error`, and the **whole search runs again** (paid again) after a pause, until `max_attempts` (5) is used up and it becomes `dead`. `last_error` can stay filled even after a later attempt ends in `done`. A `cancelled` status also exists.

`result.companies` is the raw list the provider returned, not what was stored: after dedup some of them are existing companies, and their stored values follow the fact priorities. Read [`campaign_board`](#see-the-results) or `companies` for what the CRM actually holds. All your searches: `GET /rest/v1/jobs?kind=eq.enrich&payload->>query=not.is.null&order=created_at.desc`.

### See the results

With a campaign, the results are leads on the board:

```http
GET /rest/v1/campaign_board?campaign_id=eq.3f1c9a2e-5b7d-4e8a-9c21-6d0f4b8a7e15&source=eq.maps%20search&order=created_at.desc
Accept-Profile: api_v1
```

Each row also shows `crawl_status` and `latest_jobs`, so you can watch the crawls start. Without a campaign, list the companies:

```http
GET /rest/v1/companies?source=eq.maps%20search&order=created_at.desc
Accept-Profile: api_v1
```

A company that already existed keeps its original `source`; it only shows up on the board (with lead `source` = `maps search`) if you gave a campaign.

## Good to know

:::warning
Every result page is one paid SerpAPI call (20 places per page). `max_results: 120` means up to 6 calls per search. Keep `max_results` low while you try out queries.
:::

:::warning
`maps_search` does not check that the campaign is still open. The results are enrolled when the job completes, and a finished or archived campaign refuses new leads: the paid search runs, then the whole job fails with `campaign_closed` and none of its results are saved. The same happens with `pipeline_has_no_open_stage` if the campaign's pipeline has no open stage. Check the campaign before searching, and do not close it while a search is running.
:::

- The results of one search are saved together: if one of them cannot be saved, the job fails and none are. A rare case is `presence_taken`, when a place's Maps listing is already on one company and its website on another; [merge](../data-model/companies-contacts.md) the two companies and run the search again.

:::tip
Maps search does not find e-mail addresses. Contacts come later from the crawl of each website (see [Scrape profiles](../crawling-enrichment/scrape-profiles.md)) or from you.
:::

- Many Hungarian listings show their phone in local format (`06 1 …`, `(1) 234 5678`); those are dropped, so expect a good share of results without a phone.
- Results without a website (or with only a Facebook page) are created and enrolled, but nothing is crawled for them, so rules that need crawl data leave them in the first stage.
- Jobs that fail because of the provider say why in `last_error`, for example `provider_not_configured: serpapi_maps` (the worker has no `SERPAPI_KEY`) or `serpapi_search_failed`.
- Running the same search again later is safe: known companies are found again, not duplicated, and leads already in the campaign are not enrolled twice.

## Related

- [Lead sources](overview.md)
- [Maps enricher](../crawling-enrichment/maps-enricher.md)
- [Enrollments](../campaigns/enrollments.md)
- [Qualification rules](../campaigns/qualification-rules.md)
- [Jobs and the worker](../events-automation/jobs-worker.md)
