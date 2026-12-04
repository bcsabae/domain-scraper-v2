---
title: "Fields and facts"
sidebar_position: 4
description: "Define your own fields, write values with a source, and understand which value wins: manual > derived > registry > AI > crawl = form (newer wins)."
---

# Fields and facts

:::tip TL;DR
A field is configuration (key, label, type); a fact is one value of one field with its source. For each field the fact with the highest-priority source wins and is what you see on the company, contact, enrollment or deal.
:::

## When you need this

- **Setting up a niche:** a [pack](../packs/overview.md) (or you) defines the fields your leads need, such as "Has webshop", "Revenue" or "Webshop engine". Signals, enrichers, rules and templates all refer to these keys.
- **Editing data:** every change of a value, by a person, n8n, the crawler or an AI prompt, goes through `set_fields`. Nothing writes the columns directly.
- **Answering "where does this value come from?":** the `facts` view shows every value a field ever had, with its source and the page it was found on.

## How it works

### Fields

A field definition says which key may hold which kind of value on which kind of record.

| Part | Values |
|---|---|
| `entity` | `company`, `contact`, `enrollment` (a lead in a campaign) or `deal` |
| `key` | snake_case, starts with a letter, up to 63 characters: `has_webshop`, `revenue` |
| `label` | Display name |
| `type` | `text`, `number`, `boolean`, `date`, `select`, `url` |
| `options` | A JSON object; for `select` it must have a non-empty `choices` list |
| `campaign_id` | Only for `enrollment` fields: the field exists only in this campaign |

What each type accepts:

| Type | Accepts | Refuses |
|---|---|---|
| `text` | A non-blank JSON string | `"  "`, numbers, booleans |
| `number` | A JSON number: `12`, `3.5` | `"ten"`, `"12"` |
| `boolean` | `true` or `false` | `"yes"`, `1` |
| `date` | A real date as `"YYYY-MM-DD"` | `"2026-02-30"`, `"30.01.2026"` |
| `select` | One of the strings in `options.choices` | Anything else |
| `url` | A string starting with `http://` or `https://` | `"ftp://x"`, `"example.com"` |

`null` is accepted by every type. It records "empty" with its source.

### Built-in fields and custom fields

Some fields are built in. They are stored as real columns but behave exactly like custom fields: you write them with `set_fields`, they keep facts, and the same winner rule applies.

| Entity | Built-in keys | Type |
|---|---|---|
| company | `name`, `legal_name`, `tax_no`, `reg_no`, `phone`, `address` | text |
| contact | `full_name` | text |
| contact | `email` | a valid email address |
| contact | `phone_e164` | a phone number in E.164 format, `+36301234567` |

Custom fields (the ones you define) are stored together in the record's `attributes` object, for example `"attributes": {"has_webshop": true, "revenue": 1250000000}`.

### Reserved keys

You cannot define a field with these keys (`field_key_reserved`):

- the built-in keys of the same entity (above);
- `crawl_status`, for every entity. It is computed from the company's latest crawl and is `done`, `empty` or `failed`, or missing if the website was never crawled. Qualification rules, segment filters, enricher conditions and template placeholders can all read it. See [Qualification rules](../campaigns/qualification-rules.md).

Also avoid `country` and `source` as company field keys and `role` as a contact field key. They are accepted, but conditions and placeholders read the built-in values under those names, so your field would be hidden there.

### Facts and the winner

Every write creates a fact: the value, its source, when it was observed, and optionally the page (`source_url`), the crawl or the enricher it came from. Facts are never changed or overwritten. For each record and field, the winner is chosen like this:

1. Retracted facts do not count.
2. The highest source priority wins:

| Priority | Source | Written by |
|---|---|---|
| 5 | `manual` | A person: `set_fields` (the default source), `pick_contact`, `upsert_contact`, and `upsert_company` unless you pass another source |
| 4 | `derived` | Values you compute from other values, for example a greeting name from the CEO's name in n8n. Nothing in the core writes it. |
| 3 | `registry` | The company-registry enricher, only for the keys in its `writes` list ([Registry lookup](../crawling-enrichment/registry-lookup.md)) |
| 2 | `ai` | AI enrichers, only for the keys in their `writes` list ([AI enrichers](../crawling-enrichment/ai-enrichers.md)) |
| 1 | `crawl` | Crawls (signal results and the scrape profile's `facts` mapping) and companies created by a Maps search |
| 1 | `form` | The public website form. It fills only fields that are still empty ([Website form](../lead-sources/website-form.md)). |

3. Between facts of the same priority, the newest observation wins. `crawl` and `form` share the lowest priority, so the newer of the two wins.

The winning value is copied onto the record, which is what every view, rule, template and webhook reads. Whenever a winner changes, the `fields.changed` event is recorded on the timeline.

```mermaid
flowchart LR
  A["crawl: brand_name = Festekpont"] --> W{Winner}
  B["ai: brand_name = Festékpont Kft"] --> W
  C["manual: brand_name = Festékpont"] --> W
  W -->|manual wins| R["company.attributes.brand_name = Festékpont"]
```

What this means in practice:

- A manual correction survives every later crawl, registry lookup and AI run.
- A manual `null` empties a field, and it stays empty whatever the crawler finds, until the manual fact is retracted.
- Retracting the winning fact brings back the next one: retract the manual value and the registry value shows again.

## Configure it

The hu-webshop pack defines its company fields like this (one `define_field` call each):

```json
[
  { "p_entity": "company", "p_key": "brand_name",     "p_label": "Brand name",        "p_type": "text" },
  { "p_entity": "company", "p_key": "greeting_name",  "p_label": "Greeting name",     "p_type": "text" },
  { "p_entity": "company", "p_key": "ceo_name",       "p_label": "CEO",               "p_type": "text" },
  { "p_entity": "company", "p_key": "has_webshop",    "p_label": "Has webshop",       "p_type": "boolean" },
  { "p_entity": "company", "p_key": "is_serious",     "p_label": "Serious operation", "p_type": "boolean" },
  { "p_entity": "company", "p_key": "profile",        "p_label": "Sector profile",    "p_type": "text" },
  { "p_entity": "company", "p_key": "webshop_engine", "p_label": "Webshop engine",    "p_type": "text" },
  { "p_entity": "company", "p_key": "product_url",    "p_label": "Product page",      "p_type": "url" },
  { "p_entity": "company", "p_key": "revenue",        "p_label": "Revenue (HUF)",     "p_type": "number" },
  { "p_entity": "company", "p_key": "profit",         "p_label": "Profit (HUF)",      "p_type": "number" },
  { "p_entity": "company", "p_key": "employees",      "p_label": "Employees",         "p_type": "number" },
  { "p_entity": "company", "p_key": "financial_year", "p_label": "Financial year",    "p_type": "number" }
]
```

How the pack uses them: the registry enricher writes `legal_name`, `ceo_name`, `revenue`, `profit`, `employees` and `financial_year`; the AI qualifier writes `is_serious`, `has_webshop` and `profile`; the scrape profile maps the crawl's webshop detection to `webshop_engine`. Signals such as `has_fb_pixel` get their boolean field created automatically when the signal is saved ([Signals](../crawling-enrichment/signals.md)). See [hu-webshop](../packs/hu-webshop.md).

A `select` field and a campaign-scoped enrollment field:

```json
{
  "p_entity": "company",
  "p_key": "lead_temperature",
  "p_label": "Lead temperature",
  "p_type": "select",
  "p_options": { "choices": ["cold", "warm", "hot"] }
}
```

```json
{
  "p_entity": "enrollment",
  "p_key": "ai_verdict",
  "p_label": "AI verdict",
  "p_type": "text",
  "p_options": {},
  "p_campaign_id": "0b6f3a2e-5c1d-4e8a-9f27-3d4c5b6a7e81"
}
```

| Key | Meaning | Default |
|---|---|---|
| `p_entity` | `company`, `contact`, `enrollment`, `deal` | required |
| `p_key` | The field key, snake_case. Cannot be changed later. | required |
| `p_label` | Display name | required |
| `p_type` | `text`, `number`, `boolean`, `date`, `select`, `url`. Cannot be changed later. | required |
| `p_options` | JSON object. `select` needs `choices`; other keys are kept for your own UI. | `{}` |
| `p_campaign_id` | Only for `enrollment`: the field belongs to this campaign. Two campaigns may use the same key, even with different types. | `null` (whole workspace) |

A key is unique per entity in the workspace. For enrollment fields, a workspace-wide field and a campaign field cannot share a key.

## Do it with the API

### Define a field

```http
POST /rest/v1/rpc/define_field
Content-Profile: api_v1
Content-Type: application/json

{ "p_entity": "company", "p_key": "has_webshop", "p_label": "Has webshop", "p_type": "boolean" }
```

Returns the field id. Calling it again with the same entity, key, campaign and type updates the label and options and returns the same id, so packs can be re-installed safely. Errors: `field_key_reserved`, `field_key_taken` (the key exists with another type or would clash), `unknown_entity`, `invalid_field_key`, `invalid_label`, `invalid_field_type`, `invalid_field_options`, `campaign_scope_enrollment_only`, `campaign_not_found`.

### Rename a field or change its choices

```http
POST /rest/v1/rpc/update_field
Content-Profile: api_v1
Content-Type: application/json

{ "p_id": "6a5b4c3d-2e1f-4a0b-9c8d-7e6f5a4b3c2d", "p_label": "Lead temperature", "p_options": { "choices": ["cold", "warm", "hot", "customer"] } }
```

Only the label and the options can change; leave one out (or `null`) to keep it. Existing values are not re-checked when you remove a choice. Errors: `field_not_found`, `invalid_label`, `invalid_field_options`. There is no call to delete a field.

### List fields

```http
GET /rest/v1/field_definitions?entity=eq.company&order=key
Accept-Profile: api_v1
```

Columns: `id`, `campaign_id`, `entity`, `key`, `label`, `type`, `options`, `created_at`, `updated_at`.

### Write values

```http
POST /rest/v1/rpc/set_fields
Content-Profile: api_v1
Content-Type: application/json

{
  "p_entity": "company",
  "p_id": "9d2e4f6a-1b3c-4d5e-8f70-a1b2c3d4e5f6",
  "p_values": { "brand_name": "Festékpont", "has_webshop": true, "revenue": 1250000000, "tax_no": "12345678" },
  "p_source": "manual",
  "p_source_url": null
}
```

```json
{
  "brand_name": "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d",
  "has_webshop": "2c3d4e5f-6071-4b8c-9d0e-1f2a3b4c5d6e",
  "revenue": "3d4e5f60-7182-4c9d-8e1f-2a3b4c5d6e7f",
  "tax_no": "4e5f6071-8293-4d0e-9f2a-3b4c5d6e7f80"
}
```

It returns the new fact id per key. All keys are written in one transaction: one bad value rejects the whole call.

| Argument | Meaning | Default |
|---|---|---|
| `p_entity` | `company`, `contact`, `enrollment` or `deal` | required |
| `p_id` | The record id | required |
| `p_values` | Object of key → value. `null` empties the field with this source. | required |
| `p_source` | `manual`, `derived`, `registry`, `ai`, `crawl`, `form` | `manual` |
| `p_source_url` | The page the value was found on, kept on the fact | `null` |

Errors: `unknown_field` (no such field for this entity, or an enrollment field defined only in another campaign), `invalid_field_value` (wrong type, with the expected type in the details), `unknown_source`, `values_must_be_object`, `unknown_entity`, `company_not_found` / `contact_not_found` / `enrollment_not_found` / `deal_not_found`, `company_merged` / `contact_merged`, `value_taken` (the tax or registration number, or the email, already belongs to another record).

The resulting timeline event:

```json
{
  "type": "fields.changed",
  "payload": {
    "entity": "company",
    "id": "9d2e4f6a-1b3c-4d5e-8f70-a1b2c3d4e5f6",
    "source": "manual",
    "changes": {
      "brand_name": { "from": "Festekpont", "to": "Festékpont" },
      "has_webshop": { "from": null, "to": true }
    }
  }
}
```

Only fields whose visible value really changed are listed. A crawl value that loses against a manual value creates a fact but no `fields.changed`.

### See where a value comes from

```http
GET /rest/v1/facts?entity=eq.company&subject_id=eq.9d2e4f6a-1b3c-4d5e-8f70-a1b2c3d4e5f6&field_key=eq.brand_name&retracted_at=is.null&order=priority.desc,observed_at.desc
Accept-Profile: api_v1
```

```json
[
  { "id": "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d", "entity": "company", "subject_id": "9d2e4f6a-1b3c-4d5e-8f70-a1b2c3d4e5f6", "field_key": "brand_name", "value": "Festékpont", "source": "manual", "priority": 5, "enricher_id": null, "crawl_run_id": null, "source_url": null, "observed_at": "2026-12-04T09:15:02Z", "retracted_at": null, "created_at": "2026-12-04T09:15:02Z" },
  { "id": "5f607182-93a4-4e1f-8a3b-4c5d6e7f8091", "entity": "company", "subject_id": "9d2e4f6a-1b3c-4d5e-8f70-a1b2c3d4e5f6", "field_key": "brand_name", "value": "Festekpont", "source": "crawl", "priority": 1, "enricher_id": null, "crawl_run_id": "aa11bb22-cc33-4d44-8e55-ff6677889900", "source_url": "https://festekpont-demo.hu/impresszum", "observed_at": "2026-12-03T14:12:09Z", "retracted_at": null, "created_at": "2026-12-03T14:12:09Z" }
]
```

With this filter and order, the first row is the winner. The view also contains retracted facts (with `retracted_at` set); leave out the `retracted_at` filter to see the full history.

### Withdraw a wrong value

```http
POST /rest/v1/rpc/retract_fact
Content-Profile: api_v1
Content-Type: application/json

{ "p_fact_id": "5f607182-93a4-4e1f-8a3b-4c5d6e7f8091" }
```

The fact stays in the history with `retracted_at` set and no longer counts; the next best fact becomes the winner (`fields.changed` with source `retraction`). Retracting twice is harmless. Error: `fact_not_found`.

## Good to know

:::warning
Manual means final. Anything written with the default source (`set_fields`, `upsert_company`, `pick_contact`) is `manual` and blocks all automatic updates of that field. Integrations that pass on machine data should send `crawl`, `ai` or `derived` instead.
:::

:::warning
Field keys and types cannot be changed once defined, and fields cannot be deleted. Check the key against the reserved list and the pack you use before you define it.
:::

:::tip
To "reset" a field to what the machines found, retract its manual facts instead of typing the crawled value back in; that way the next crawl can still update it.
:::

- Enrichers can only write keys listed in their `writes`, and those keys must be defined fields.
- Enrollment fields are how campaign-specific verdicts are stored (for example a qualification score per campaign); company fields are shared by all campaigns.
- An enrollment only accepts workspace-wide enrollment fields and the fields of its own campaign. A key defined only in another campaign always fails with `unknown_field`. `invalid_field_value` comes only when the enrollment's own campaign defines the key with a different type than the value you send.
- Merges copy facts from the loser to the winner without recording `fields.changed`.
- The worker never calls `set_fields`; its results come in through its own job calls and become `crawl`, `registry` or `ai` facts.

## Related

- [Companies and contacts](companies-contacts.md)
- [Qualification rules](../campaigns/qualification-rules.md)
- [Signals](../crawling-enrichment/signals.md)
- [Enrichers](../crawling-enrichment/enrichers.md)
- [Templates and sequences](../outreach/templates-sequences.md)
- [Events](../events-automation/events.md)
- [hu-webshop pack](../packs/hu-webshop.md)
