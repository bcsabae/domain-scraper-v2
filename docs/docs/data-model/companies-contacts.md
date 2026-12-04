---
title: "Companies and contacts"
sidebar_position: 3
description: "Create or find companies, attach websites and listings, pick contacts, set the primary contact, merge duplicates, archive, and keep notes, tasks and owners."
---

# Companies and contacts

:::tip TL;DR
A company is found or created with `upsert_company`, which dedups by tax number, registration number and website. Contacts are created only when you pick one (`pick_contact`), add one yourself (`upsert_contact`) or someone fills in the website form; a picked contact becomes the company's primary contact.
:::

## When you need this

- **Daily work (business owner):** review a lead, pick the right email from its crawl, add a note, set a follow-up task, merge a duplicate.
- **Setup and import (integrator):** load an existing customer list, connect n8n or your own forms so that companies arrive without duplicates. Importing existing data is a manual step for now: you call `upsert_company` and `upsert_contact` yourself (see [API import](../lead-sources/api-import.md)).

## How it works

### Companies

A company has a few built-in columns and any number of your own fields:

| Column | Meaning |
|---|---|
| `name`, `legal_name` | Display name and registered name |
| `country` | ISO 3166 two-letter code, such as `HU` |
| `tax_no`, `reg_no` | Tax number and company registration number. Unique per country within the workspace. |
| `phone`, `address` | Switchboard phone and address of the company |
| `attributes` | Your own fields, such as `brand_name` or `has_webshop` (see [Fields and facts](fields-facts.md)) |
| `source` | Where the lead came from, a free label. The platform sets `maps search` (Maps search) and `website form` (the form); for imports you choose, such as `import` |
| `owner_id` | The member responsible for it |
| `primary_contact_id` | The contact emails go to by default |
| `archived_at` | Set when archived (soft delete) |

The built-in columns and the attributes are never written directly. They show the winning [fact](fields-facts.md) of each field. That is why a manual correction survives the next crawl.

### Presences

A presence is a place where the company exists online. A company can have several.

| `kind` | Example | How it is stored |
|---|---|---|
| `domain` | `https://www.Festekpont-demo.hu/shop?x=1` | Normalised to `festekpont-demo.hu` (lower case, no scheme, no `www.`, no port, path, query or fragment). Stored URL becomes `https://festekpont-demo.hu`. |
| `maps` | Google Maps place id `ChIJ2eUgeAK6QUcR…` | Sent as `identifier`: kept exactly as given (case sensitive). Sent as `url`: normalised like the kinds below. |
| `facebook`, `linkedin`, `other` | A profile URL | The URL without scheme (and without `www.` when a scheme was present), query, `#fragment` and trailing slash. Not lower-cased. |

:::warning
Only `domain` presences are lower-cased. `https://facebook.com/Festekpont` and `https://facebook.com/festekpont` are two different presences, so the same profile can end up on two companies. Send profile URLs in one consistent form.
:::

A presence identifies one company: the same website cannot belong to two companies (`presence_taken`). The website is what gets crawled. IP addresses, `localhost` and internal host names are refused as websites (`invalid_domain`). A presence can also belong to a contact (for example a personal LinkedIn profile), but LinkedIn outreach is not part of v1.

### How `upsert_company` finds an existing company

```mermaid
flowchart TD
  A[upsert_company] --> B{Same tax_no?<br/>same country or no country sent}
  B -- yes --> U[Update that company]
  B -- no --> C{Same reg_no?}
  C -- yes --> U
  C -- no --> D{Any presence already known?<br/>e.g. same normalised domain}
  D -- yes --> U
  D -- no --> N[Create a new company<br/>event company.created]
  U --> F[Write the values as facts]
  N --> F
  F --> P[Attach the presences]
  N --> T[Start enrichers with trigger on_create]
```

Merged companies are never matched; their winner is.

Matching compares the numbers exactly as sent. `12345678-2-42` and `12345678` are different tax numbers, and a tax number sent with `"country": "HU"` does not match a company stored without a country. Neither case raises `value_taken`, so you silently get a duplicate.

:::tip
Be consistent across all your sources (imports, n8n, Maps, the registry): always send the same country, and the same format of tax and registration number (for Hungarian companies, the 8-digit tax number base as the registry lookup uses it).
:::

### Contacts exist only when picked

A crawl finds many emails and phone numbers. They stay in the crawl results (`crawl_runs` view, see [Scrape profiles](../crawling-enrichment/scrape-profiles.md)) until you choose one. Picking creates the contact, keeps the page it came from on its facts, and makes it the company's primary contact.

| Contact column | Meaning |
|---|---|
| `kind` | `person` (has a name) or `generic` (a shared mailbox such as `info@…`) |
| `full_name`, `role` | Name and job title |
| `email` | Unique within the workspace, case-insensitive. A contact is found again by its email. |
| `phone_e164` | Phone in E.164 format, such as `+36301234567` |
| `email_status` | `unknown`, `valid` or `bounced` |
| `source` | `crawl_pick` (picked), `manual` (upsert_contact default), `website form` (created by the form), or what you sent |
| `company_id` | The company. A contact may also exist without one. |

A company can have several contacts. Exactly one (or none) is the primary contact. Emails of an [enrollment](../campaigns/enrollments.md) go to the primary contact unless the enrollment names another one.

### Merging duplicates

`merge_companies(loser, winner)` folds the loser into the winner:

- contacts, presences, enrollments, deals, messages, tasks, notes and timeline entries move to the winner;
- if both were in the same campaign, the two enrollments become one;
- the loser's facts are copied for fields the winner has no value for (the winner's values stay);
- the winner keeps its primary contact, or takes the loser's if it had none;
- the loser disappears from the views and refuses new values (`company_merged`), but it is kept with its history; event `company.merged`. The copied facts do not record `fields.changed`.

`merge_contacts(loser, winner)` does the same for contacts:

- both must belong to the same company (`contacts_in_different_companies` otherwise). A loser without a company can be merged into any contact;
- if the loser was a company's primary contact, the winner becomes that company's primary contact (unlike a company merge, where the winner's own primary is kept);
- no event is recorded.

### Archive and restore

`archive` deletes nothing, and archived rows stay in the views. It sets `archived_at` on a company, contact or campaign, and `restore` clears it. Archived companies are left out of filter segments and automatic recrawls. Archiving a contact removes it as primary contact. Filter the views with `archived_at=is.null` to show only active records. To delete personal data for good, use `erase_company` / `erase_contact` ([Workspaces, members and access](workspaces-access.md)).

### Notes, tasks and owners

- **Notes** are timeline entries of type `note` on a company, contact, enrollment or deal.
- **Tasks** are calls, meetings or to-dos with a due date and an owner. Open tasks are in the `my_tasks` view. When a task falls due, the `task.due` event fires (checked every 5 minutes).
- **Owners** can be set on companies, enrollments, deals and tasks. Only active owners and members can own; integration and worker logins cannot.

## Configure it

The JSON you send to `upsert_company`:

```json
{
  "p_values": {
    "name": "Festékpont",
    "country": "HU",
    "tax_no": "12345678",
    "source": "maps search",
    "phone": "+3612345678",
    "brand_name": "Festékpont Webshop"
  },
  "p_presences": [
    { "kind": "domain", "url": "https://www.festekpont-demo.hu/" },
    { "kind": "maps", "identifier": "ChIJ2eUgeAK6QUcRqVd9rP0demo" }
  ],
  "p_source": "manual"
}
```

| Key | Meaning | Default |
|---|---|---|
| `p_values.country` | ISO code, stored on the company (set only if it had none). Not a field. | none |
| `p_values.source` | The lead source label. Not a field; set only when the company is created. | none |
| other keys of `p_values` | Field values: built-in (`name`, `legal_name`, `tax_no`, `reg_no`, `phone`, `address`) or your own company fields. Unknown keys fail with `unknown_field`. | none |
| `p_presences[]` | Websites and listings: `kind` plus `url` or `identifier` | `[]` |
| `p_source` | The fact source of the values: `manual`, `derived`, `registry`, `ai`, `crawl` or `form` | `manual` |

The JSON you send to `upsert_contact`:

```json
{
  "p_values": {
    "company_id": "9d2e4f6a-1b3c-4d5e-8f70-a1b2c3d4e5f6",
    "kind": "person",
    "full_name": "Kiss Anna",
    "role": "CEO",
    "email": "anna@festekpont-demo.hu",
    "phone_e164": "+36301234567",
    "source": "import"
  }
}
```

| Key | Meaning |
|---|---|
| `id` | Update this contact. Without it, the contact is found by `email`, or created. |
| `company_id` | Attach to this company. A contact already at another company is not moved (`contact_belongs_to_other_company`). |
| `kind`, `role`, `source` | Plain columns (`source` only on create) |
| other keys | Field values (`full_name`, `email`, `phone_e164`, your own contact fields), always written as `manual` facts |

## Do it with the API

### Create or find a company

```http
POST /rest/v1/rpc/upsert_company
Content-Profile: api_v1
Content-Type: application/json

{ "p_values": { "name": "Festékpont", "country": "HU", "tax_no": "12345678", "source": "maps search" },
  "p_presences": [{ "kind": "domain", "url": "https://www.festekpont-demo.hu/" }] }
```

Returns the company id. Errors: `values_must_be_object`, `presences_must_be_array`, `invalid_country` (not a two-letter code), `invalid_domain`, `invalid_presence_kind`, `presence_identifier_required`, `presence_taken`, `unknown_field`, `invalid_field_value`, `unknown_source`, `value_taken` (the tax or registration number belongs to another company).

### Add a website or listing

```http
POST /rest/v1/rpc/add_presence
Content-Profile: api_v1
Content-Type: application/json

{ "p_company_id": "9d2e4f6a-1b3c-4d5e-8f70-a1b2c3d4e5f6", "p_contact_id": null, "p_kind": "maps", "p_url": null, "p_identifier": "ChIJ2eUgeAK6QUcRqVd9rP0demo" }
```

Returns the presence id; adding the same presence again returns the same id. Errors: `subject_required` (neither company nor contact), `presence_taken`, `invalid_domain`, `presence_identifier_required`.

### Pick a contact from the crawl

```http
POST /rest/v1/rpc/pick_contact
Content-Profile: api_v1
Content-Type: application/json

{ "p_company_id": "9d2e4f6a-1b3c-4d5e-8f70-a1b2c3d4e5f6",
  "p_email": "anna@festekpont-demo.hu",
  "p_phone": "+36301234567",
  "p_name": "Kiss Anna",
  "p_source_url": "https://festekpont-demo.hu/kapcsolat" }
```

- Give at least one of email, phone or name (`contact_value_required`).
- The same email finds the existing contact (case-insensitive). With only a phone, a contact of this company with that phone is reused.
- With a name the contact is a `person`, without one a `generic` contact.
- A pick with only a name (no email, no phone) always creates a new contact.
- The values are stored as `manual` facts with `p_source_url` as the page they came from.
- The contact becomes the primary contact (the latest pick wins) and is restored if it was archived. Event `contact.picked`.
- Errors: `contact_belongs_to_other_company`, `company_not_found`, `company_merged`, `invalid_field_value` (email or phone in the wrong format).

### Add or update a contact by hand

```http
POST /rest/v1/rpc/upsert_contact
Content-Profile: api_v1
Content-Type: application/json

{ "p_values": { "company_id": "9d2e4f6a-1b3c-4d5e-8f70-a1b2c3d4e5f6", "email": "anna@festekpont-demo.hu", "full_name": "Kiss Anna", "role": "CEO" } }
```

Returns the contact id. It does not change the primary contact.

:::warning
Without `id` and without `email`, `upsert_contact` always creates a new contact. Re-running an import of contacts that have only a name or a phone creates duplicates each time. Also, unlike `pick_contact`, it does not restore an archived contact it finds by email.
:::

### Set the primary contact

```http
POST /rest/v1/rpc/set_primary_contact
Content-Profile: api_v1
Content-Type: application/json

{ "p_company_id": "9d2e4f6a-1b3c-4d5e-8f70-a1b2c3d4e5f6", "p_contact_id": "c4b3a291-7e6d-4c5b-9a8f-0e1d2c3b4a59" }
```

Send `null` as the contact to clear it. Errors: `contact_not_in_company`, `primary_contact_unavailable` (archived or merged contact).

### Merge, archive, restore

```http
POST /rest/v1/rpc/merge_companies
Content-Profile: api_v1
Content-Type: application/json

{ "p_loser": "1f2e3d4c-5b6a-4978-8a9b-0c1d2e3f4a5b", "p_winner": "9d2e4f6a-1b3c-4d5e-8f70-a1b2c3d4e5f6" }
```

```http
POST /rest/v1/rpc/archive
Content-Profile: api_v1
Content-Type: application/json

{ "p_entity": "company", "p_id": "1f2e3d4c-5b6a-4978-8a9b-0c1d2e3f4a5b" }
```

`merge_contacts` takes the same two arguments. `restore` takes the same arguments as `archive`; `p_entity` is `company`, `contact` or `campaign`. Errors: `merge_into_self`, `company_merged` / `contact_merged` (one side is already merged), `not_archivable`, `company_not_found`, `contact_not_found`.

### Notes and tasks

A subject is a JSON object with one or more of `company_id`, `contact_id`, `enrollment_id`, `deal_id`.

```http
POST /rest/v1/rpc/add_note
Content-Profile: api_v1
Content-Type: application/json

{ "p_subject": { "company_id": "9d2e4f6a-1b3c-4d5e-8f70-a1b2c3d4e5f6" }, "p_text": "Called, interested. Send the proposal next week." }
```

```http
POST /rest/v1/rpc/create_task
Content-Profile: api_v1
Content-Type: application/json

{ "p_subject": { "contact_id": "c4b3a291-7e6d-4c5b-9a8f-0e1d2c3b4a59" },
  "p_kind": "call",
  "p_due_at": "2026-12-10T09:00:00+01:00",
  "p_owner": null,
  "p_notes": "Ask about the ERP" }
```

- `p_kind` is `call`, `meeting` or `todo` (`invalid_task_kind` otherwise).
- A task on a contact also gets the contact's company.
- Without `p_owner` the task belongs to the caller, if the caller is an owner or member.
- `complete_task` with `{ "p_id": "<task id>" }` marks it done; it leaves `my_tasks`.
- Errors: `subject_must_be_object`, `subject_required`, `note_text_required`, `company_not_found` / `contact_not_found` / `enrollment_not_found` / `deal_not_found` (also for another workspace's ids), `task_not_found`.

### Assign an owner

```http
POST /rest/v1/rpc/assign_owner
Content-Profile: api_v1
Content-Type: application/json

{ "p_entity": "company", "p_id": "9d2e4f6a-1b3c-4d5e-8f70-a1b2c3d4e5f6", "p_user_id": "3c2b1a09-8f7e-4d6c-b5a4-938271605f4e" }
```

`p_entity` is `company`, `enrollment`, `deal` or `task`; `p_user_id` comes from the `members` view, or `null` to unassign. Errors: `not_ownable`, `owner_must_be_active_person`.

### Read companies and contacts

```http
GET /rest/v1/companies?archived_at=is.null&order=last_activity_at.desc.nullslast&limit=50
Accept-Profile: api_v1
```

`companies` (merged companies left out): `id`, `name`, `legal_name`, `country`, `tax_no`, `reg_no`, `phone`, `address`, `attributes`, `source`, `owner_id`, `primary_contact_id`, `primary_contact_name`, `primary_contact_email`, `domain` (the first website), `last_activity_at`, `archived_at`, `created_at`, `updated_at`. Filter on your own fields with PostgREST JSON paths, for example `attributes->>has_webshop=eq.true`.

```http
GET /rest/v1/company_detail?id=eq.9d2e4f6a-1b3c-4d5e-8f70-a1b2c3d4e5f6
Accept-Profile: api_v1
```

```json
[
  {
    "id": "9d2e4f6a-1b3c-4d5e-8f70-a1b2c3d4e5f6",
    "name": "Festékpont",
    "country": "HU",
    "tax_no": "12345678",
    "attributes": { "brand_name": "Festékpont Webshop", "has_webshop": true, "webshop_engine": "shoprenter" },
    "primary_contact_id": "c4b3a291-7e6d-4c5b-9a8f-0e1d2c3b4a59",
    "presences": [
      { "id": "7e6d5c4b-3a29-4180-9f8e-7d6c5b4a3921", "kind": "domain", "identifier": "festekpont-demo.hu", "url": "https://festekpont-demo.hu", "contact_id": null }
    ],
    "contacts": [
      { "id": "c4b3a291-7e6d-4c5b-9a8f-0e1d2c3b4a59", "kind": "person", "full_name": "Kiss Anna", "role": "CEO", "email": "anna@festekpont-demo.hu", "phone_e164": "+36301234567", "email_status": "unknown", "archived_at": null }
    ],
    "enrollments": [
      { "id": "e1d2c3b4-a596-4877-8695-a4b3c2d1e0f9", "campaign_id": "0b6f3a2e-5c1d-4e8a-9f27-3d4c5b6a7e81", "campaign_name": "HU webshops Q1", "stage_key": "strong", "stage_label": "Strong", "outcome_reason": null, "next_action_at": null }
    ],
    "deals": [],
    "latest_crawl": { "id": "aa11bb22-cc33-4d44-8e55-ff6677889900", "status": "done", "finished_at": "2026-12-03T14:12:09Z", "signals": { "has_fb_pixel": true }, "screenshots": {}, "stats": {} }
  }
]
```

`company_detail` also has the plain company columns (`legal_name`, `reg_no`, `phone`, `address`, `source`, `owner_id`, `archived_at`, timestamps). It is the one call a lead-review screen needs.

```http
GET /rest/v1/contacts?company_id=eq.9d2e4f6a-1b3c-4d5e-8f70-a1b2c3d4e5f6&archived_at=is.null
Accept-Profile: api_v1
```

`contacts` (merged contacts left out): `id`, `company_id`, `company_name`, `kind`, `full_name`, `role`, `email`, `phone_e164`, `email_status`, `source`, `attributes`, `is_primary`, `archived_at`, `created_at`, `updated_at`.

Notes are read from the `timeline` view, tasks from `my_tasks`; see [Timeline](../events-automation/timeline.md).

## Good to know

:::warning
`upsert_company` writes its values as `manual` facts unless you pass `p_source`. Manual values beat every crawl, registry and AI result. When you import data that is not checked by a person, pass a lower source (for example `"p_source": "crawl"`) so that enrichment can still improve it.
:::

:::warning
`upsert_company` with only a name always creates a new company: names are not used for matching. Send a website, tax number or registration number whenever you have one, or you will collect duplicates you later need to merge.
:::

:::tip
To fix a wrong pick, pick the right email instead: the newest pick becomes primary. Then archive the wrong contact, or retract its wrong value (see [Fields and facts](fields-facts.md)).
:::

- `country` matters for matching: a tax or registration number sent with `"country": "HU"` only matches a company stored with country `HU` (not one stored without a country). A call without a country matches any country.
- Picking an email that already belongs to a contact of another company fails; merge or correct the other one first.
- Events from this page: `company.created`, `company.merged`, `contact.picked`, `fields.changed`, `task.due`. See [Events](../events-automation/events.md).

## Related

- [Fields and facts](fields-facts.md)
- [Do-not-contact list](do-not-contact.md)
- [Enrollments](../campaigns/enrollments.md)
- [Lead sources](../lead-sources/overview.md)
- [Scrape profiles](../crawling-enrichment/scrape-profiles.md)
- [Timeline](../events-automation/timeline.md)
