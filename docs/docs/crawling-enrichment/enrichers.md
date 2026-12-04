---
title: "Enrichers"
sidebar_position: 4
description: "The common model of registry, AI and Maps enrichers: kinds, providers, triggers, conditions, writes, and how to run and monitor them."
---

# Enrichers

:::tip TL;DR
An enricher is a saved JSON configuration that asks an outside source (a company registry, an AI model, Google Maps) about companies and writes the answers into fields. You save it with `save_enricher`, it runs on a trigger or with `run_enricher`, and each lead shows its status in `campaign_board.latest_enrichments`.
:::

## When you need this

- To add data the website does not give you: revenue and CEO from a registry, a sector profile and a "serious operation?" verdict from an AI.
- To find new companies (the Maps kind).
- Whenever you design what fills which field, and in which order.

## How it works

### Kinds and providers

| `kind` | What it does | Provider (`config.provider`) | Job kind | Details |
|---|---|---|---|---|
| `registry` | Looks a company up by its registration or tax number | `hu_beszamolo` | `registry` | [Registry lookup](registry-lookup.md) |
| `ai_prompt` | Sends company data, crawl text and screenshots to a model, writes its JSON answer | `anthropic_claude`, `openai_compatible_llm` | `enrich` | [AI enrichers](ai-enrichers.md) |
| `maps` | Searches Google Maps and creates companies | `serpapi_maps` | `enrich` | [Maps enricher](maps-enricher.md) |

The worker picks the code to run by `config.provider`. API keys never go into the enricher: they are settings of the worker (environment variables), so the enricher JSON holds no secrets.

### Triggers

| `trigger` | When the enricher is queued for a company |
|---|---|
| `after_crawl` | After each `done` crawl, and again after any registry or AI result, if its `condition` now holds and it has no queued, running or done job since the latest crawl (a failed or dead job does not count, see [Chaining](#chaining-after-a-done-crawl)) |
| `on_create` | When the company is created (API upsert, Maps search, website form) |
| `manual` (default) | Only when you call `run_enricher` |
| `schedule` | Accepted but not implemented yet; nothing queues it |

Any enricher can also be run by hand with `run_enricher`, whatever its trigger.

### Chaining after a done crawl

```mermaid
sequenceDiagram
  participant W as Worker
  participant DB as Database
  W->>DB: crawl done (facts: tax_no, reg_no, webshop_engine)
  DB->>DB: queue after_crawl enrichers whose condition holds
  DB->>DB: re-run qualification rules
  W->>DB: registry result (legal_name, revenue, employees, ...)
  DB->>DB: queue after_crawl enrichers not yet run since this crawl<br/>(e.g. one with condition "revenue gt 100000000")
  DB->>DB: re-run qualification rules
  W->>DB: AI result (is_serious, has_webshop, profile)
  DB->>DB: re-run qualification rules
```

So an enricher's `condition` decides both **whether** and **when** it runs: an AI prompt with `{"field": "revenue", "op": "gt", "value": 100000000}` waits until the registry has written `revenue`. An enricher already queued, running or done since the latest crawl is not queued again until the next crawl. An enricher whose job **failed** or went **dead** is queued again on every later data event of the same crawl (each registry or AI result), and each of those attempts may cost a paid call.

### Conditions

`condition` uses the same JSON as [qualification rules](../campaigns/qualification-rules.md): `{"field": …, "op": …, "value": …}` with `eq`, `neq`, `in`, `gt`, `gte`, `lt`, `lte`, `contains`, `exists`, `missing`, combined with `all`, `any`, `not`. It reads every company field (including `country` and `source`) plus the computed `crawl_status`. No condition means "always".

### Provider config is lenient

Unlike scrape profiles, the provider keys in `config` are not checked strictly: unknown keys are ignored. A typo such as `"max_token": 4000` or `"lookup_ordr"` is silently dropped and the default is used. Check spelling against the provider's page.

### Writes

`writes` lists the field keys the enricher may write. Values for any other key are dropped by the worker, and the database refuses them as a second guard (`field_not_writable`). Results are stored as facts with source `registry` or `ai` and the enricher's id, so you can always see where a value came from. Registry beats AI, AI beats crawl, and a manual value beats them all (see [fields and facts](../data-model/fields-facts.md)).

### Refresh

`refresh_after` (an interval such as `"180 days"`) stops `run_enricher` and the triggers from repeating an enricher for a company that already has a successful result younger than that. For registry enrichers it is also the maximum age of the shared registry cache.

## Configure it

The registry enricher of the hu-webshop pack:

```json
{
  "kind": "registry",
  "name": "Hungarian company registry (beszamolo)",
  "trigger": "after_crawl",
  "refresh_after": "180 days",
  "condition": {"any": [{"field": "reg_no", "op": "exists"}, {"field": "tax_no", "op": "exists"}]},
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

| Key | Meaning | Default |
|---|---|---|
| `id` | Update this enricher. Without `id`, an enricher with the same `name` is updated, else created | none |
| `kind` | `registry`, `ai_prompt` or `maps`; fixed after creation | required |
| `name` | Unique name; shown in `latest_enrichments` | required |
| `config` | Provider settings; must contain `provider` (a string). Replaced as a whole when sent. See the kind's page | required |
| `writes` | Field keys this enricher may write | `[]` |
| `condition` | When it may run for a company; `null` clears it | none (always) |
| `refresh_after` | Interval before a successful result is refreshed, e.g. `"30 days"` | none (always re-runs) |
| `trigger` | `after_crawl`, `on_create`, `manual`, `schedule` | `manual` |
| `enabled` | Disabled enrichers never run | `true` |

## Do it with the API

### Save an enricher

```http
POST /rest/v1/rpc/save_enricher
Content-Profile: api_v1
Content-Type: application/json

{ "p_values": { "kind": "ai_prompt", "name": "Lead qualifier", "trigger": "after_crawl", "writes": ["is_serious"], "config": { "provider": "anthropic_claude", "model": "claude-opus-5-5", "system_prompt": "…", "user_template": "{{page_content}}", "inputs": ["page_content"], "response_schema": { "type": "object", "properties": { "is_serious": { "type": "boolean" } } } } } }
```

Returns the enricher id. Errors: `enricher_provider_required` (`config` sent without a string `provider`), `invalid_condition`, `enricher_not_found`. A new enricher sent without `config`, with an unknown `kind` or `trigger`, or with a `refresh_after` that is not an interval gives a raw database error (a constraint violation or cast error, not a named code); always send `kind`, `name` and `config.provider` together. The provider-specific keys are checked by the worker when the job runs (`invalid_enricher_config: <field>: <message>`), not when saving.

List enrichers:

```http
GET /rest/v1/enrichers?select=id,kind,name,trigger,enabled,writes,condition,refresh_after,config
Accept-Profile: api_v1
```

Disable one by saving `{"id": "…", "enabled": false}`.

### Run an enricher

```http
POST /rest/v1/rpc/run_enricher
Content-Profile: api_v1
Content-Type: application/json

{ "p_enricher_id": "2c4e6a8b-0d1f-4b3c-9e5a-7f1d3b5c9e02", "p_company_ids": ["0b6f3c1e-8a4d-4f2b-9c71-5e2a1d9f7b30", "6d8f0b2c-4e6a-4c8d-a1f3-5b7d9e1a3c64"] }
```

Returns how many jobs were queued. Companies whose `condition` fails, that have a result younger than `refresh_after`, or that already have this enricher queued, are skipped silently. Errors: `enricher_not_found`, `enricher_disabled`, `company_not_found`. Maps enrichers are not run this way; use `maps_search`.

### Watch the status per lead

`campaign_board.latest_enrichments` holds the newest job of each enricher for the lead's company, keyed by enricher id:

```http
GET /rest/v1/campaign_board?campaign_id=eq.<id>&select=id,company_name,stage_key,crawl_status,latest_enrichments
Accept-Profile: api_v1
```

```json
[
  {
    "id": "a1c3e5f7-9b2d-4f6a-8c0e-2d4f6b8a0c35",
    "company_name": "Example Shop Kft.",
    "stage_key": "strong",
    "crawl_status": "done",
    "latest_enrichments": {
      "2c4e6a8b-0d1f-4b3c-9e5a-7f1d3b5c9e02": {"name": "Hungarian company registry (beszamolo)", "kind": "registry", "status": "done", "last_error": null, "updated_at": "2026-12-04T09:14:02Z"},
      "7e9a1c3e-5b7d-4f9a-8c2e-4a6c8e0b2d46": {"name": "Lead qualifier", "kind": "ai_prompt", "status": "failed", "last_error": "claude_output_truncated: max_tokens", "updated_at": "2026-12-04T09:14:20Z"}
    }
  }
]
```

`status` is the job status: `queued`, `running`, `done`, `failed` (no retry), `dead` (retries used up) or `cancelled`. Each enricher keeps its own entry, so one failing AI prompt cannot hide another. Crawl and other job kinds are in `latest_jobs`. The full job list is the `jobs` view (filter `enricher_id=eq.<id>`).

### Worker errors common to all kinds

| Error | Meaning | Retried |
|---|---|---|
| `provider_not_configured: <provider>` | The provider name is wrong, or the worker has no keys for this provider while it has keys for another provider of the same kind (with no provider of a kind configured at all, a worker claiming that kind does not start) | no |
| `provider_kind_mismatch: <provider> serves <kind>` | The provider does not fit the enricher's `kind` | no |
| `invalid_enricher_config: <field>: <message>` | A provider key is missing or wrong | no |
| `<service>_auth_rejected: http 401` (or `403`) | The provider refused the API key | no |
| `<service>_request_rejected: http <n>` | Another 4xx from the provider | no |
| `<service>_unavailable: http <n>`, `<service>_unreachable: <error>` | 408, 429, 5xx, timeouts, network errors | yes |
| `<service>_invalid_response: …` | The provider answered with something that is not a JSON object | yes |
| `unknown_field`, `invalid_field_value` | A key in `writes` is not a defined field, or the value does not fit the field type | no |

`<service>` is `registry`, `claude`, `llm` or `serpapi`.

## Good to know

:::danger
Never put `phone`, contact `email` or similar contact fields in an AI enricher's `writes`. Crawled pages are untrusted text; a page can try to talk the model into returning a different address (prompt injection). The platform does not block it for you: keeping these keys out of `writes` is the rule.
:::

:::warning
`writes` is not checked against your fields when you save. A typo (`revnue`) or an undefined field fails every job of that enricher with `unknown_field`. Define fields first with [`define_field`](../data-model/fields-facts.md).
:::

:::warning
`on_create` runs before any crawl exists. An AI enricher with crawl inputs (`all_urls`, `page_content`) or `images` fails with `crawl_run_required`, and a registry enricher usually finds no tax or registration number yet. Use `on_create` only for data you already send when creating the company; use `after_crawl` for everything else.
:::

:::tip
Order work with conditions instead of hoping for timing: put cheap, certain steps (registry) first and make the expensive AI prompt wait for them with a condition.
:::

## Related

- [Registry lookup](registry-lookup.md)
- [AI enrichers](ai-enrichers.md)
- [Maps enricher](maps-enricher.md)
- [Qualification rules](../campaigns/qualification-rules.md)
- [Jobs and the worker](../events-automation/jobs-worker.md)
