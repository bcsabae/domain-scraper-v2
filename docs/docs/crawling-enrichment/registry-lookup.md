---
title: "Registry lookup"
sidebar_position: 5
description: "Fill legal name, CEO, revenue, profit and headcount from the Hungarian company registry (hu_beszamolo provider)."
---

# Registry lookup

:::tip TL;DR
A `registry` enricher with provider `hu_beszamolo` looks a Hungarian company up by its registration number (falling back to its tax number) and writes registry data such as legal name, CEO, revenue and employees into company fields. It needs the beszamoloscraper service running next to the worker.
:::

## When you need this

- You qualify Hungarian companies and want hard numbers (revenue, profit, headcount) instead of guesses.
- You want the official legal name and the CEO's name for your emails.

The [hu-webshop pack](../packs/hu-webshop.md) installs this enricher ready to use.

## How it works

```mermaid
flowchart TD
  A["Crawl done: tax_no / reg_no found<br/>(facts from hu.company_info)"] --> B{"condition:<br/>country HU and<br/>reg_no or tax_no exists"}
  B -- yes --> C["registry job"]
  C --> D{"Fresh record in the<br/>shared registry cache?"}
  D -- yes --> F["Map record with field_map"]
  D -- no --> E["Look up by reg number,<br/>then by tax number (first 8 digits)"]
  E -- "found" --> G["Store raw record in the shared cache"] --> F
  E -- "nothing found" --> X["Job fails:<br/>registry_result_empty"]
  F --> H["Write only keys in writes<br/>(source: registry)"]
  H --> I["Rules re-run, after_crawl enrichers re-checked"]
```

1. **Identifiers.** The lookup uses the company's `reg_no` and `tax_no` fields. With the hu-webshop profile these come from the crawl (`hu.company_info` check, mapped in the profile's `facts`); you can also set them yourself or import them.
2. **Lookup order.** `lookup_order` (default `["reg", "tax"]`) is tried in order. A tax number is sent as its first `tax_number_digits` digits (the 8-digit base number). "Not found" (or an answer that maps to no value) moves on to the next number; a temporary error on one number also moves on, and the job is retried only if no number succeeded.
3. **Shared cache.** The raw registry record is cached for all workspaces, keyed by country, provider and number. A cached record younger than the enricher's `refresh_after` (30 days when unset) is used without calling the registry. Your own field mapping is applied per workspace, so the cache never holds one workspace's field values.
4. **Mapping.** `field_map` maps record keys to your field keys. Whole-number strings (`"125 000 000"`) become numbers. Only keys listed in `writes` are written, as facts with source `registry` and source URL `https://e-beszamolo.im.gov.hu`.
5. **Empty is a failure.** If no number finds a record with mapped values, the job fails visibly with `registry_result_empty` and nothing is written. You see it in `campaign_board.latest_enrichments` with status `failed`, and rules that wait for `revenue` simply do not fire.

## Configure it

Based on the hu-webshop enricher (`v2/packs/hu-webshop/seed.sql`):

```json
{
  "kind": "registry",
  "name": "Hungarian company registry (beszamolo)",
  "trigger": "after_crawl",
  "refresh_after": "180 days",
  "condition": {"all": [
    {"field": "country", "op": "eq", "value": "HU"},
    {"any": [{"field": "reg_no", "op": "exists"}, {"field": "tax_no", "op": "exists"}]}
  ]},
  "writes": ["legal_name", "ceo_name", "revenue", "profit", "employees", "financial_year"],
  "config": {
    "provider": "hu_beszamolo",
    "lookup_order": ["reg", "tax"],
    "tax_number_digits": 8,
    "field_map": {
      "CompanyName": "legal_name",
      "CEO": "ceo_name",
      "Sales": "revenue",
      "Profit": "profit",
      "EmployeesNum": "employees",
      "DisclosureYear": "financial_year"
    }
  }
}
```

This is the pack's enricher with one addition: the `country` check. The pack itself ships only the `any` part. Adding `country = HU` keeps the job from running (and failing with `invalid_cache_key`) for companies without a Hungarian country, see the warning below.

The fields it writes must exist; the pack defines them with one `define_field` call each (entity, key, label, type):

```json
[
  {"entity": "company", "key": "ceo_name", "label": "CEO", "type": "text"},
  {"entity": "company", "key": "revenue", "label": "Revenue (HUF)", "type": "number"},
  {"entity": "company", "key": "profit", "label": "Profit (HUF)", "type": "number"},
  {"entity": "company", "key": "employees", "label": "Employees", "type": "number"},
  {"entity": "company", "key": "financial_year", "label": "Financial year", "type": "number"}
]
```

(`legal_name` is a core company field.)

### `config` keys (`hu_beszamolo`)

| Key | Meaning | Default |
|---|---|---|
| `provider` | `hu_beszamolo` | required |
| `lookup_order` | Which numbers to try, in order: `reg`, `tax` | `["reg", "tax"]` |
| `tax_number_digits` | How many leading digits of the tax number to send | `8` |
| `field_map` | `{registry record key: field key}`; at least one entry | required |

Unknown keys in `config` are ignored, so a misspelled key silently falls back to its default. Record keys you can map include `CompanyName`, `CEO`, `Sales`, `Profit`, `EmployeesNum`, `DisclosureYear`, `RegistrationNumber` and `TaxNumber` (what beszamoloscraper returns). The common enricher keys (`trigger`, `condition`, `writes`, `refresh_after`) are explained on [Enrichers](enrichers.md).

### The beszamoloscraper service

The registry is reached through a separate service, beszamoloscraper, which the worker calls at `GET <BESZAMOLO_URL>/lookup?reg=…` or `?tax=…` with basic auth. Set these worker settings and add `registry` to `WORKER_KINDS`:

| Worker setting | Meaning |
|---|---|
| `BESZAMOLO_URL` | Base URL of the service, e.g. `http://registry:5000` |
| `BESZAMOLO_USER`, `BESZAMOLO_PASSWORD` | Basic auth of the service |

`hu_beszamolo` is the only registry provider, so a worker with `registry` in `WORKER_KINDS` refuses to start when these settings are missing or only partly set.

For local use, the repository's `docker-compose.registry.yml` starts a `registry` service next to the worker:

```bash
cd v2
docker compose -f docker-compose.yml -f docker-compose.registry.yml up -d registry
```

## Do it with the API

Save it like any enricher (`save_enricher`, see [Enrichers](enrichers.md)). To look companies up now, for example after you typed in their tax numbers:

```http
POST /rest/v1/rpc/run_enricher
Content-Profile: api_v1
Content-Type: application/json

{ "p_enricher_id": "2c4e6a8b-0d1f-4b3c-9e5a-7f1d3b5c9e02", "p_company_ids": ["0b6f3c1e-8a4d-4f2b-9c71-5e2a1d9f7b30"] }
```

Companies without either number are skipped by the condition. See where a value came from:

```http
GET /rest/v1/facts?subject_id=eq.0b6f3c1e-8a4d-4f2b-9c71-5e2a1d9f7b30&source=eq.registry&select=field_key,value,source_url,observed_at
Accept-Profile: api_v1
```

### Errors on registry jobs

| Error | Meaning | Retried |
|---|---|---|
| `registry_result_empty` | No number found a record with mapped values (or every mapped value was outside `writes`) | no |
| `registry_identifier_missing` | The company has neither a usable `reg_no` nor a tax number with enough digits | no |
| `registry_auth_rejected: http 401` (or `403`) | Wrong `BESZAMOLO_USER` / `BESZAMOLO_PASSWORD` | no |
| `registry_request_rejected: http <n>` | Another 4xx from the service (other than 404/422, which mean "not found") | no |
| `registry_unavailable: http 503`, `registry_unreachable: …` | The service or the upstream registry is down (also 408, 429) | yes |
| `registry_invalid_response: …` | The service answered with something that is not a JSON object | yes |
| `provider_not_configured: <name>` | `config.provider` is not `hu_beszamolo` | no |
| `invalid_cache_key: reg` / `invalid_cache_key: tax` | The company's `country` is not `HU` (see below) | no |
| `invalid_enricher_config: …` | E.g. an empty `field_map` | no |

## Good to know

:::warning
Set the company's `country` to `HU`. Registry records are filed under their country; a company with no country (or another one) cannot store the record it found and the job fails with `invalid_cache_key`. Maps search can set the country for you (`config.country`), and imports should send it.
:::

:::warning
A registry value outranks crawl and AI values of the same field. If you map `CompanyName` to `legal_name`, the registry's legal name replaces the one the crawl read from the imprint. A value you set by hand still wins over both.
:::

:::tip
`refresh_after` controls cost and freshness at once: within that time the enricher does not run again for the company, and other workspaces asking about the same number get the cached record instead of a new lookup.
:::

## Related

- [Enrichers](enrichers.md)
- [Scrape profiles](scrape-profiles.md) (`hu.company_info` and `facts`)
- [Fields and facts](../data-model/fields-facts.md)
- [hu-webshop pack](../packs/hu-webshop.md)
