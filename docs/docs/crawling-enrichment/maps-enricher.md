---
title: "Maps enricher"
sidebar_position: 7
description: "Configure the serpapi_maps enricher that turns a Google Maps search into companies, presences and campaign leads."
---

# Maps enricher

:::tip TL;DR
A `maps` enricher with provider `serpapi_maps` is the configuration behind `maps_search`: it searches Google Maps through SerpAPI and turns each place into a company with a Maps presence and, when it has one, a website. Save one enricher; then every `maps_search` call uses it.
:::

## When you need this

- You build lead lists from local businesses ("építőanyag kereskedés" in Győr, "plumber" in Leeds).
- You want new companies to be enrolled into a campaign and crawled automatically.

How to run searches day to day is described in [Maps search](../lead-sources/maps-search.md); this page is about the enricher's configuration and what it produces.

## How it works

```mermaid
flowchart LR
  A["maps_search(query, location, campaign)"] --> B["enrich job<br/>(serpapi_maps)"]
  B --> C["SerpAPI google_maps<br/>pages of 20"]
  C --> D["Each place → company<br/>name, phone, address, country"]
  D --> E["Presences:<br/>maps place + website"]
  E --> N["New companies:<br/>on_create enrichers run"]
  N --> F{"campaign given?"}
  F -- yes --> G["Enrolled → crawl queued<br/>→ crawling and enrichment chain"]
  F -- no --> H["Company only"]
```

1. `maps_search` queues one `enrich` job for the workspace's maps enricher (the oldest enabled one). The same query, location and campaign cannot be queued twice while one is waiting or running.
2. The worker asks SerpAPI's Google Maps engine for the query. `location` is either a place name (sent with the configured `zoom`) or exact coordinates in Google's `@lat,lng,zoomz` form. Results come in pages of 20 until `max_results` places are collected or there are no more.
3. Places are de-duplicated by Google place id.
4. Each place becomes a company:

| Company value | From the place |
|---|---|
| `name` | The place title (places without a title are skipped) |
| `phone` | The phone number, only if it is in international `+…` form; local formats are dropped |
| `address` | The address |
| `country` | `config.country` (the same for every result) |
| `source` | `maps search` |

| Presence | From the place |
|---|---|
| `maps` | The Google place id, with a `https://www.google.com/maps/place/?q=place_id:…` link |
| `domain` | The website, if it is a normal site |
| `facebook`, `linkedin`, `other` | The website, if it is a profile page (facebook.com, linkedin.com, instagram.com, tiktok.com, youtube.com, x.com, business.site, sites.google.com, ...) |

5. Companies are matched against existing ones (by presence), so a repeated search updates instead of duplicating. Values are written as facts with source `crawl`, the lowest rank (shared with the website form), so they never overwrite data you, a registry or an AI provided. Every newly created company runs the workspace's `on_create` enrichers, with or without a campaign.
6. With a campaign, every company is enrolled (source `maps search`); a company that was never crawled gets its crawl queued with the campaign's scrape profile, which starts the [crawling and enrichment chain](overview.md). Companies with only a Facebook page have no `domain` presence and are not crawled.

## Configure it

```json
{
  "kind": "maps",
  "name": "Google Maps (SerpAPI)",
  "config": {
    "provider": "serpapi_maps",
    "max_results": 60,
    "zoom": 13,
    "hl": "hu",
    "country": "HU"
  }
}
```

| Key | Meaning | Default |
|---|---|---|
| `provider` | `serpapi_maps` | required |
| `max_results` | Places per search, 1 to 120 (SerpAPI returns 20 per page, each page is one paid call) | `20` |
| `zoom` | Map zoom used with a place-name `location`, 3 to 21 (higher = smaller area) | `13` |
| `hl` | Language of the results, e.g. `hu`, `en` | SerpAPI default |
| `country` | Two-letter upper-case country code set on every created company, e.g. `HU` (not `hu`, not `Hungary`; see the warning below) | none |

Unknown keys in `config` are ignored, so a typo (`"max_result"`) silently falls back to the default. `trigger`, `condition`, `writes` and `refresh_after` play no role for a maps enricher: it only runs through `maps_search`.

The SerpAPI key is a worker setting, not part of the enricher: set `SERPAPI_KEY` in the worker's environment and add `enrich` to `WORKER_KINDS`.

## Do it with the API

Save the enricher once:

```http
POST /rest/v1/rpc/save_enricher
Content-Profile: api_v1
Content-Type: application/json

{ "p_values": { "kind": "maps", "name": "Google Maps (SerpAPI)", "config": { "provider": "serpapi_maps", "max_results": 60, "hl": "hu", "country": "HU" } } }
```

Then search:

```http
POST /rest/v1/rpc/maps_search
Content-Profile: api_v1
Content-Type: application/json

{ "p_query": "építőanyag kereskedés", "p_location": "Győr, Hungary", "p_campaign_id": "4b6d8f0a-2c4e-4a6c-8e0a-1c3e5a7c9e57" }
```

It returns the job id; follow it in the `jobs` view. Errors from the call:

| Code | Meaning |
|---|---|
| `query_required` | Empty `p_query` |
| `maps_enricher_missing` | No enabled `maps` enricher in the workspace |
| `maps_search_already_queued` | The same search is already waiting or running |
| `campaign_not_found` | Unknown `p_campaign_id` |

Errors on the job:

| Error | Meaning | Retried |
|---|---|---|
| `serpapi_search_failed` | SerpAPI answered with an error (other than "no results") | no |
| `serpapi_auth_rejected: http 401` | Wrong `SERPAPI_KEY` | no |
| `serpapi_unavailable`, `serpapi_unreachable` | Rate limit, outage, network | yes |
| `provider_not_configured: serpapi_maps` | The worker has no `SERPAPI_KEY` | no |
| `invalid_enricher_config: …` | E.g. `max_results` above 120 | no |
| `invalid_country` | `config.country` is not a two-letter upper-case code; the search was already paid and nothing is created | no |
| `campaign_closed` | The campaign is archived or finished; the whole search is lost | no |
| `pipeline_has_no_open_stage` | The campaign's pipeline has no open stage to enroll into; the whole search is lost | no |

A search that finds nothing completes with no companies.

## Good to know

:::warning
`country` is not checked when you save the enricher. Anything but a two-letter upper-case code (`"hu"`, `"Hungary"`) makes every search fail at the very end with `invalid_country`, after SerpAPI was paid, and nothing is created. Likewise, searching into an archived or finished campaign fails with `campaign_closed`. Check both before running large searches.
:::

:::tip
Set `country`. The [registry lookup](registry-lookup.md) only works for companies whose country matches the registry (`HU` for `hu_beszamolo`).
:::

:::warning
`max_results` is per search and every 20 results are one SerpAPI call. A broad query with `max_results: 120` costs six calls each time you run it.
:::

:::note
Only the oldest enabled maps enricher is used. To switch settings, update that enricher (save it again with the same `name`) rather than adding a second one.
:::

## Related

- [Maps search](../lead-sources/maps-search.md)
- [Enrichers](enrichers.md)
- [Companies and contacts](../data-model/companies-contacts.md)
- [Enrollments](../campaigns/enrollments.md)
