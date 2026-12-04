---
title: "Importing through the API"
sidebar_position: 4
description: "Create or update companies and contacts with upsert_company, pick_contact and upsert_contact, enroll them, and bulk-import a spreadsheet by looping the calls."
---

# Importing through the API

:::tip TL;DR
Send each company to `upsert_company` (values + websites), add its contact with `pick_contact` or `upsert_contact`, then `enroll` the companies into a campaign; for a spreadsheet, loop these calls row by row.
:::

## When you need this

- You have companies in another CRM, a spreadsheet or a scraper of your own and want them in a campaign.
- You are an integrator syncing a client's system into the workspace.
- You are moving existing data over. In v1 this is a **manual owner step**: there is no import screen and no file upload, you (or your script) call the API once per row.

## How it works

```mermaid
flowchart LR
  R[Row of your data] --> U[upsert_company<br/>values + presences]
  U -->|company id| P[pick_contact or<br/>upsert_contact]
  U -->|company ids| E[enroll]
  E --> C[Rules sort the leads<br/>crawls are queued]
```

`upsert_company` first looks for a company you already have, in this order:

1. the same `tax_no`; if you send a `country`, only a company with exactly that country matches (a company stored *without* a country does not),
2. the same `reg_no`, with the same country rule,
3. any of the same presences: the same website domain, the same Maps place (its place id), the same Facebook page, and so on.

If it finds one, it adds your values to that company and attaches any new presences; otherwise it creates the company (recording a `company.created` [event](../events-automation/events.md) and starting the `on_create` [enrichers](../crawling-enrichment/enrichers.md)). Either way it returns the company id, so calling it twice with the same data (with a tax number, registration number or website in it) is safe.

Creating companies does **not** crawl them or put them in a campaign. That happens when you `enroll` them: each new lead starts in the campaign's first stage, the [qualification rules](../campaigns/qualification-rules.md) sort it, and, if none of the company's websites has ever been crawled (whatever the outcome), a crawl is queued for each of its website domains. A company that was crawled before gets no new crawl, even for a website you just added; queue one with `queue_crawl` (see [Lead sources](overview.md)).

## Configure it

### The company

```json
{
  "p_values": {
    "name": "Example Shop",
    "legal_name": "Example Shop Kft.",
    "country": "HU",
    "tax_no": "12345678-2-42",
    "reg_no": "01-09-123456",
    "phone": "+3612345678",
    "address": "1111 Budapest, Példa u. 1.",
    "source": "import 2026-12",
    "monthly_orders": 450
  },
  "p_presences": [
    { "kind": "domain", "url": "https://www.exampleshop.hu/" },
    { "kind": "facebook", "url": "https://www.facebook.com/exampleshop" }
  ],
  "p_source": "manual"
}
```

| Key | Meaning | Default |
|---|---|---|
| `p_values.name`, `legal_name`, `tax_no`, `reg_no`, `phone`, `address` | The built-in company fields, all free text (no format check, not even on `phone`; only blank text is refused). `tax_no` and `reg_no` are unique per country in the workspace. | — |
| `p_values.country` | Two-letter ISO code (`HU`, `DE`). Anything else gives `invalid_country`. Set only if the company has no country yet. | — |
| `p_values.source` | Free-text label of where the company came from, shown as `source` in the `companies` view. Set only when the company is created. | none |
| `p_values.<custom key>` | Any custom company field you defined (here `monthly_orders`), see [Fields and facts](../data-model/fields-facts.md). An undefined key gives `unknown_field`; a value of the wrong type gives `invalid_field_value`. | — |
| `p_presences` | Array of `{kind, url}` or `{kind, url, identifier}`. Kinds: `domain`, `maps`, `facebook`, `linkedin`, `other`. A `domain` URL is reduced to its domain (`www.`, path and query are dropped). For the other kinds the `identifier` is what dedups; without one, the URL minus its scheme, `www.`, query string (`?…`), `#…` and trailing `/` is used (case kept). See the warning below. | `[]` |
| `p_source` | The **fact source** your values are stored with: `manual`, `derived`, `registry`, `ai`, `crawl` or `form`. It decides which value wins when several sources disagree. | `manual` |

Every value is stored as a [fact](../data-model/fields-facts.md) with `p_source`. The winning value is the one with the strongest source; between facts of the same source, the newest wins. With the default `manual` (the strongest), your import overrides what the crawl, the registry or AI found, and only a later manual edit replaces it. With `registry` or `ai` it loses to manual values and ties with those sources by date. `crawl` and `form` share the lowest rank: a `crawl` import replaces older crawl and Maps values and is itself replaced by the next crawl that finds that field. There is no "only fill empty values" source for API imports.

### The contact

Two calls, for two situations:

| Call | Use it when | What it does |
|---|---|---|
| `pick_contact` | Made for "select this contact" after looking at a crawled site; handy for one-off additions. | Finds the contact by e-mail (or by phone within the company) or creates it, writes the values, and **makes it the company's primary contact** (the one campaigns write to). A new contact gets `source` = `crawl_pick`, whatever its real origin. |
| `upsert_contact` | Imports: you choose the `source` label, role and custom fields. | Finds the contact by `id` or e-mail or creates it, writes the values. Does not change the primary contact; follow it with `set_primary_contact`. |

For an import, `upsert_contact` + `set_primary_contact` is the better pair: the contacts keep your own `source` label.

:::warning
Both calls find an existing contact by e-mail only (`pick_contact` also by the exact phone within the same company). A row without an e-mail creates a **new** contact every time you run it, so a rerun duplicates those contacts.
:::

`pick_contact` arguments:

```json
{
  "p_company_id": "5d2a8f61-3c4e-4b7a-9e10-8f6b2c1d7a93",
  "p_email": "anna@exampleshop.hu",
  "p_phone": "+36301234567",
  "p_name": "Anna Kovács",
  "p_source_url": "https://exampleshop.hu/kapcsolat"
}
```

At least one of `p_email`, `p_phone`, `p_name` is required (`contact_value_required`). `p_source_url` is optional and is kept on the facts as the page the contact came from. A contact without a name is a `generic` contact (like `info@…`), with a name a `person`.

`upsert_contact` takes one JSON object:

```json
{
  "p_values": {
    "company_id": "5d2a8f61-3c4e-4b7a-9e10-8f6b2c1d7a93",
    "email": "anna@exampleshop.hu",
    "full_name": "Anna Kovács",
    "phone_e164": "+36301234567",
    "kind": "person",
    "role": "CEO",
    "source": "import 2026-12"
  }
}
```

| Key | Meaning | Default |
|---|---|---|
| `id` | Update this contact. Without it the contact is found by `email`. | — |
| `company_id` | The company the contact belongs to. | none |
| `email`, `full_name`, `phone_e164` | Built-in fields. Phones must be in international format (`+36…`), e-mails valid, otherwise `invalid_field_value`. | — |
| `kind` | `person` or `generic`. | `person` |
| `role` | Free-text job title. | none |
| `source` | Free-text origin label, set when the contact is created. | `manual` |
| `<custom key>` | Any custom contact field you defined. | — |

`upsert_contact` always stores its values as `manual` facts. Make one of them the primary contact with `set_primary_contact`.

## Do it with the API

All calls need the auth headers described in [Calling the API](../api/calling-the-api.md). A script is best run as a member with the `integration` role (see [Workspaces and access](../data-model/workspaces-access.md)).

### 1. Create or find the company

```http
POST /rest/v1/rpc/upsert_company
Content-Profile: api_v1
Content-Type: application/json

{
  "p_values": { "name": "Example Shop", "country": "HU", "tax_no": "12345678-2-42", "source": "import 2026-12" },
  "p_presences": [{ "kind": "domain", "url": "exampleshop.hu" }]
}
```

Returns the company id:

```json
"5d2a8f61-3c4e-4b7a-9e10-8f6b2c1d7a93"
```

### 2. Add the contact

```http
POST /rest/v1/rpc/upsert_contact
Content-Profile: api_v1
Content-Type: application/json

{ "p_values": { "company_id": "5d2a8f61-3c4e-4b7a-9e10-8f6b2c1d7a93", "email": "anna@exampleshop.hu", "full_name": "Anna Kovács", "source": "import 2026-12" } }
```

Returns the contact id. Make it the one campaigns write to:

```http
POST /rest/v1/rpc/set_primary_contact
Content-Profile: api_v1
Content-Type: application/json

{ "p_company_id": "5d2a8f61-3c4e-4b7a-9e10-8f6b2c1d7a93", "p_contact_id": "a7c3e9d1-2b4f-4e6a-8c0d-1f3b5a7c9e2d" }
```

### 3. Enroll into a campaign

```http
POST /rest/v1/rpc/enroll
Content-Profile: api_v1
Content-Type: application/json

{
  "p_campaign_id": "3f1c9a2e-5b7d-4e8a-9c21-6d0f4b8a7e15",
  "p_company_ids": ["5d2a8f61-3c4e-4b7a-9e10-8f6b2c1d7a93", "8e4b1c7a-6d2f-4a9e-b3c5-0f7d9a1e3b62"],
  "p_source": "import 2026-12"
}
```

Returns the ids of the *new* leads only; companies already in the campaign are skipped. `p_source` labels the leads (default `manual`). Enrolling is described fully in [Enrollments](../campaigns/enrollments.md).

### Bulk import from a spreadsheet

Save the sheet as CSV and loop over the rows. This example reads `name,website,tax_no,email,contact_name` (a simple CSV without commas or quotes inside values), creates every company and contact, collects the ids and enrolls them in one call at the end. It needs `jq` 1.6 or newer and `curl` 7.76 or newer (for `--fail-with-body`).

```bash
#!/usr/bin/env bash
set -uo pipefail

API="http://127.0.0.1:54321/rest/v1/rpc"
CAMPAIGN="3f1c9a2e-5b7d-4e8a-9c21-6d0f4b8a7e15"
LABEL="import 2026-12"
# SUPABASE_ANON_KEY and ACCESS_TOKEN: see "Calling the API"

rpc() {
  curl -sS --fail-with-body "$API/$1" \
    -H "apikey: $SUPABASE_ANON_KEY" \
    -H "Authorization: Bearer $ACCESS_TOKEN" \
    -H "Content-Profile: api_v1" \
    -H "Content-Type: application/json" \
    -d "$2"
}

: > company_ids.txt
row=1
# tr strips Windows line endings; "|| [ -n ... ]" keeps a last line without a newline
tail -n +2 companies.csv | tr -d '\r' | while IFS=, read -r name website tax_no email contact_name || [ -n "$name" ]; do
  row=$((row + 1))
  body=$(jq -n --arg name "$name" --arg website "$website" --arg tax "$tax_no" --arg label "$LABEL" '{
    p_values: ({name: $name, country: "HU", source: $label}
               + (if $tax == "" then {} else {tax_no: $tax} end)),
    p_presences: (if $website == "" then [] else [{kind: "domain", url: $website}] end)
  }')
  if ! answer=$(rpc upsert_company "$body"); then
    echo "row $row: upsert_company failed: $answer" >&2
    continue
  fi
  company=$(jq -r . <<< "$answer")
  if [ -n "$email" ]; then
    contact_body=$(jq -n --arg c "$company" --arg e "$email" --arg n "$contact_name" --arg label "$LABEL" \
      '{p_values: ({company_id: $c, email: $e, source: $label} + (if $n == "" then {} else {full_name: $n} end))}')
    if ! contact=$(rpc upsert_contact "$contact_body"); then
      echo "row $row: upsert_contact failed: $contact" >&2
    else
      rpc set_primary_contact "$(jq -n --arg c "$company" --arg p "$(jq -r . <<< "$contact")" \
        '{p_company_id: $c, p_contact_id: $p}')" > /dev/null \
        || echo "row $row: set_primary_contact failed" >&2
    fi
  fi
  echo "$company" >> company_ids.txt
done

rpc enroll "$(jq -n --arg camp "$CAMPAIGN" --arg label "$LABEL" --rawfile ids company_ids.txt \
  '{p_campaign_id: $camp, p_company_ids: ($ids | split("\n") | map(select(. != ""))), p_source: $label}')"
```

Each call is its own transaction: a failing row is reported on stderr with its row number and the error body (for example `{"code":"22023","message":"invalid_domain",…}`), and the other rows are still saved. Fix the rows and run the script again: companies with a tax number, registration number or website and contacts with an e-mail are found again, not duplicated. Enrolling thousands of companies at once queues thousands of crawls; the worker works through them, but you may prefer batches of a few hundred.

### Errors you can get

| Error | Meaning |
|---|---|
| `invalid_country` | `country` is not a two-letter ISO code. |
| `invalid_domain` | A `domain` presence is not a public domain (`localhost`, an IP address, an internal host name, garbage). |
| `invalid_presence_kind` | The presence kind is not one of `domain`, `maps`, `facebook`, `linkedin`, `other`. |
| `presence_identifier_required` | A presence has neither `url` nor `identifier`. |
| `presence_taken` | That website (or other presence) already belongs to a different company than the one your tax number, registration number or other presence matched. Fix the data or [merge](../data-model/companies-contacts.md) the companies. |
| `value_taken` | The value is unique and another record holds it: a `tax_no` or `reg_no` of another company in the same country (for example when your website matched company A but your tax number is B's), or an `email` of another contact. |
| `unknown_field` | A key in the values is neither a built-in field nor a defined custom field. |
| `invalid_field_value` | A value has the wrong type or format (blank text, a phone not in `+…` format, a bad e-mail). |
| `unknown_source` | `p_source` is not one of the fact sources. |
| `values_must_be_object` / `presences_must_be_array` | The JSON has the wrong shape. |
| `contact_value_required` | `pick_contact` got no e-mail, phone or name. |
| `contact_belongs_to_other_company` | `pick_contact` or `upsert_contact` (with `company_id`): that e-mail is already a contact of another company; contacts are never moved silently. |
| `contact_not_in_company` | `set_primary_contact` was given a contact of another company. |
| `company_not_found` / `contact_not_found` / `campaign_not_found` | The id does not exist in this workspace. |
| `company_merged` / `contact_merged` | The id belongs to a record that was merged into another; use the surviving record. |
| `campaign_closed` | You tried to enroll into a finished or archived campaign. |
| `pipeline_has_no_open_stage` | The campaign's pipeline has no open stage for new leads. |

The general error format is in [Errors](../api/errors.md).

## Good to know

:::warning
The default `p_source` of `upsert_company` is `manual`, the strongest source. Importing an old spreadsheet over companies the platform already knows will replace newer registry or crawl values with your old ones. If you import with `"p_source": "crawl"` instead, remember that such values are replaced by the next crawl that finds the same field. Pick the source that matches where the data really came from.
:::

:::warning
Country matters for dedup. If you send `"country": "HU"` with a tax number, a company already stored with that tax number but **no** country is not found, and a duplicate is created. Send the country consistently (always, or never), or set it on existing companies first. The script above always sends `HU`.
:::

:::warning
For `maps`, `facebook`, `linkedin` and `other` presences, send an `identifier` whenever there is a stable id. Without it the URL minus its query string is used, so all Maps place links (`https://www.google.com/maps/place/?q=place_id:…`) or Facebook `profile.php?id=…` links collapse into one presence: companies get merged by mistake or refused with `presence_taken`. For `maps` always send the place id: `{ "kind": "maps", "identifier": "ChIJxxxxxxxxxxxxxxxx" }`. A Maps place id dedups just like a website.
:::

:::warning
Without a tax number, registration number or website, there is nothing to dedup on: every call creates a new company, even with the same name. Always send at least one of them.
:::

:::tip
Already-imported companies show up with `source` = your label: `GET /rest/v1/companies?source=eq.import%202026-12` with `Accept-Profile: api_v1`. Do-not-contact lists from an old tool go in with `add_suppression`, see [Do-not-contact](../data-model/do-not-contact.md).
:::

## Related

- [Lead sources](overview.md)
- [Companies and contacts](../data-model/companies-contacts.md)
- [Fields and facts](../data-model/fields-facts.md)
- [Enrollments](../campaigns/enrollments.md)
- [Calling the API](../api/calling-the-api.md)
- [Errors](../api/errors.md)
