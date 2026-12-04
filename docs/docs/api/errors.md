---
title: "Errors"
sidebar_position: 3
description: "How errors come back from the API, the four error classes, and what each common error code means and what to do about it."
---

# Errors

:::tip TL;DR
A refused call comes back as a JSON body with a SQLSTATE `code` (the class) and a snake_case `message` (the reason, e.g. `empty_placeholder`). Branch on those two, not on the HTTP status, and show the reader a sentence for each message you expect.
:::

## When you need this

Whenever your UI or integration has to react to a refusal: tell the user why a draft could not be made, retry a send later, or stop an import row that is malformed.

## How an error looks

Every RPC checks its input and the caller's rights before it changes anything. If a check fails, the whole call is rolled back and the API answers with a PostgREST error body:

```http
POST /rest/v1/rpc/draft_message
Content-Profile: api_v1
Content-Type: application/json

{ "p_enrollment_id": "e4a1c2d3-5b6f-4a7e-8c9d-0f1e2a3b4c5d" }
```

```http
HTTP/1.1 400 Bad Request
Content-Type: application/json

{ "code": "22023", "message": "empty_placeholder", "details": "greeting_name", "hint": null }
```

A call in a workspace the login does not belong to:

```http
POST /rest/v1/rpc/move_stage
Content-Profile: api_v1
Content-Type: application/json
x-workspace-id: 8b7a6c5d-4e3f-4a2b-9c1d-0e9f8a7b6c5d

{ "p_enrollment_id": "e4a1c2d3-5b6f-4a7e-8c9d-0f1e2a3b4c5d", "p_stage_key": "qualified" }
```

```http
HTTP/1.1 403 Forbidden
Content-Type: application/json

{ "code": "42501", "message": "not_a_member", "details": "", "hint": null }
```

| Key | Meaning |
|---|---|
| `code` | The SQLSTATE: which class of error (see below) |
| `message` | The reason as a stable snake_case code. This is what your code should match on |
| `details` | Extra context for some codes: the offending key, value or status (e.g. the missing placeholders, the unknown field key, the message's current status). Empty string when there is none |
| `hint` | Always `null` for the product's own errors |

## The error classes

| `code` | Class | Typical HTTP status | What it means | What to do |
|---|---|---|---|---|
| `22023` | Invalid input | 400 | The request is wrong or not possible in the current state (bad value, unknown field, missing contact, empty placeholder) | Show the message; fix the input. Retrying the same call fails again |
| `42501` | Forbidden | 403 | The caller may not do this: wrong workspace, wrong role (owner-only RPC, worker RPC), deactivated login | Check login, role and `x-workspace-id`. Do not retry |
| `P0002` | Not found | 500 (see note) | The id does not exist in this workspace (or belongs to another workspace) | Refresh the list; the record was deleted, merged or never existed |
| `55000` | Conflict, retry later | 500 (see note) | Something is in progress right now (a send is running) | Wait a few seconds and retry |
| `23514` | Raw check violation | 400 | A database check refused a value an RPC did not validate itself (see [Errors without a product code](#errors-without-a-product-code)) | Fix the value; the message names the database constraint, not a snake_case code |
| `22P02` | Malformed value | 400 | A value could not be read as its type, typically an id that is not a valid UUID (`invalid input syntax for type uuid`) | Send a well-formed UUID |
| `54000` | Rate limited | 429 (website form) | Only behind the website form: too many submissions per minute | Wait and resubmit |

:::note
PostgREST picks the HTTP status from the SQLSTATE class; `P0002` and `55000` are not in its list of client errors, so they may arrive as HTTP 500 even though nothing broke. Always read `code` and `message`.
:::

PostgREST's own errors have codes starting with `PGRST`, for example `PGRST202` (no RPC with these argument names: check spelling and types), `PGRST116` (a single-row read matched zero or several rows) and `PGRST301` / `PGRST303` (the access token is invalid or expired: refresh it or sign in again).

### Errors without a product code

Two kinds of errors come straight from the database, with a PostgreSQL message instead of a snake_case code:

- **`23514` check violation.** A few RPCs store a value without checking it first, so a wrong value is refused by a database constraint: an invalid segment `kind` in `save_segment`, an invalid contact `kind` in `upsert_contact` and an unknown `provider` in `save_mail_account`. The `message` reads like `new row for relation "segments" violates check constraint …`. Send the allowed values and you will not see it.
- **`22P02` malformed value.** An argument (or an id inside a JSON argument, such as `"pipeline_id"` in `p_values`) that is not a valid UUID, number or date. The `message` reads like `invalid input syntax for type uuid: "abc"`.

### The website form answers differently

The public `ingest` edge function does not pass the PostgREST body on. It answers with its own status and a small body:

```http
HTTP/1.1 429 Too Many Requests
Content-Type: application/json

{ "error": "rate_limited" }
```

| `error` | HTTP | Meaning |
|---|---|---|
| Any product code (e.g. `campaign_closed`, `message_too_long`) | 400 | Invalid input (`22023`) |
| `invalid_ingest_key` | 403 | Wrong or rotated form key (`42501`) |
| A `…_not_found` code | 404 | (`P0002`) |
| `rate_limited` | 429 | Too many submissions this minute |
| `payload_too_large` | 413 | Body over 16 KB |
| `invalid_json` | 400 | The body is not a JSON object |
| `method_not_allowed` | 405 | Not a POST (or OPTIONS) |
| `internal_error` | 500 | Anything else; details are only in the function's log |

See [Website form](../lead-sources/website-form.md).

## Common codes

Grouped by area. Codes not listed here exist (the product has well over 100), but they are either worker-only or self-explanatory configuration checks named after the key that is wrong (e.g. `invalid_stage_key`, `invalid_delay`, `invalid_url`).

### Access and workspace

| Code | Class | Meaning | What to do |
|---|---|---|---|
| `workspace_ambiguous` | 22023 | The login belongs to several workspaces and no `x-workspace-id` was sent; comes from reads (GET on a view) as well as RPCs | Send the header ([Calling the API](./calling-the-api.md)) |
| `invalid_workspace_header` | 22023 | `x-workspace-id` is not a UUID | Send the workspace id from the `workspaces` view |
| `not_a_member` | 42501 | Not an active member of that workspace; comes from reads as well as RPCs | Check the header and that the membership is not deactivated |
| `forbidden` | 42501 | The role may not call this RPC (owner-only, worker-only, or a worker calling a client RPC) | Use an owner login, or the right RPC |
| `owner_must_be_active_person` | 22023 | An owner (of a company, lead, deal or task) must be an active `owner` or `member`, not an integration user | Pass a person's user id |
| `invalid_ingest_key` | 42501 | Website form: the `x-ingest-key` is wrong or rotated (HTTP 403 from the form) | Use the current key ([Website form](../lead-sources/website-form.md)) |
| `rate_limited` | 54000 | Website form: more than `ingest_per_minute` submissions in the last minute (default 30) | Retry later, or raise the limit with `update_workspace_settings` |

### Records and fields

| Code | Class | Meaning | What to do |
|---|---|---|---|
| `company_not_found`, `contact_not_found`, `enrollment_not_found`, `deal_not_found`, `campaign_not_found`, `message_not_found`, `task_not_found`, … | P0002 | No such id in this workspace | Refresh; the record is gone or in another workspace |
| `company_merged`, `contact_merged` | 22023 | The record was merged into another one | Reload and use the winner's id |
| `unknown_field` | 22023 | `set_fields` (or a worker result) used a key that is not a defined field; `details` = the key | Define the field first or fix the key ([Fields and facts](../data-model/fields-facts.md)) |
| `invalid_field_value` | 22023 | The value does not fit the field type; `details` like `employees expects number` | Send the right type |
| `unknown_source` | 22023 | `p_source` is not one of the fact sources (manual, derived, registry, ai, crawl, form) | Leave it out (manual) or use a valid source |
| `value_taken` | 22023 | A unique value (e.g. a tax number) already belongs to another record; `details` = the key | Merge the two companies or fix the value |
| `field_key_reserved`, `field_key_taken` | 22023 | `define_field` used a built-in key (`name`, `crawl_status`, …) or one that exists | Pick another key |
| `presence_taken` | 22023 | That website or profile already belongs to another company; `details` = that company's id | Open that company, or merge |
| `contact_belongs_to_other_company`, `contact_not_in_company` | 22023 | The contact is attached to another company | Pick a contact of this company |
| `values_must_be_object`, `values_must_be_array` | 22023 | A JSON argument has the wrong shape | Send an object / array |
| `invalid_condition` | 22023 | A rule, segment or enricher condition JSON is malformed | Check the condition format ([Qualification rules](../campaigns/qualification-rules.md)) |
| `not_archivable` | 22023 | `archive` / `restore` with an entity that cannot be archived; `details` = the entity | Use `company`, `contact` or `campaign` |
| `unknown_entity` | 22023 | `set_fields`, `define_field` or a subject used an unknown entity name; `details` = the entity | Use `company`, `contact`, `enrollment` or `deal` |
| `not_ownable` | 22023 | `assign_owner` with an entity that has no owner; `details` = the entity | Use `company`, `enrollment`, `deal` or `task` |
| `subject_must_be_object`, `subject_required` | 22023 | `add_note`, `create_task` or `trigger_webhook` got a subject that is not an object or names nothing (e.g. `{}`); `add_presence` without a company or contact | Send e.g. `{ "company_id": "…" }` |
| `note_text_required` | 22023 | `add_note` with empty text | Send the text |
| `primary_contact_unavailable` | 22023 | `set_primary_contact` with an archived or merged contact | Restore the contact, or pick another |
| `contacts_in_different_companies` | 22023 | `merge_contacts` of contacts that belong to two companies | Merge the companies first, or move the contact |
| `merge_depth_exceeded` | 22023 | A merge whose winner was itself merged away, or whose loser already absorbed other records | Merge into the final winner (reload ids first) |
| `segment_not_static` | 22023 | `add_to_segment` / `remove_from_segment` on a filter segment | Only static segments have hand-picked members; change the filter instead |
| `campaign_scope_enrollment_only` | 22023 | `define_field` with `p_campaign_id` for an entity other than `enrollment` | Campaign-scoped fields are enrollment fields only |
| `merge_into_self` | 22023 | Loser and winner are the same | Pick two different records |

Two codes are internal guards that the RPCs never trigger: `fact_immutable` (22023, a stored fact cannot be edited, only retracted) and `projection_owned` (42501, the displayed field values can only be written through facts). If you ever see them, report it as a bug.

### Campaigns, leads and deals

| Code | Class | Meaning | What to do |
|---|---|---|---|
| `campaign_closed` | 22023 | `enroll` into an archived or finished campaign | A finished one: `update_campaign` with `{"status": "active"}`; an archived one: `restore` with `p_entity: "campaign"`. Or use another campaign |
| `campaign_name_required` | 22023 | `create_campaign` without a name | Send `name` |
| `pipeline_has_no_open_stage` | 22023 | `enroll` or `create_deal` on a pipeline without an open stage to start in | Add an open stage with `save_pipeline` |
| `stage_not_found` | P0002 | `move_stage` / `move_deal` with a stage key the pipeline does not have | Read the keys from the `stages` view |
| `unknown_campaign_stage` | 22023 | Campaign settings (`stage_on_sent`, …) name a stage the pipeline lacks; `details` = the key | Fix the settings |
| `invalid_campaign_settings` | 22023 | Campaign settings JSON does not match the allowed shape | See [Campaigns](../campaigns/campaigns.md) |
| `stage_in_use` | 22023 | `save_pipeline` would remove a stage that still has leads or deals | Move them first |
| `use_close_deal` | 22023 | `move_deal` to a won/lost stage | Call `close_deal` |
| `won_required` | 22023 | `close_deal` with `"p_won": null` (leaving `p_won` out entirely gives `PGRST202`, no such function) | Send `true` or `false` |
| `pipeline_required` | 22023 | `create_campaign` without `pipeline_id`; or `create_deal` without `pipeline_id` while the workspace has zero or several sales pipelines | Pass `pipeline_id` in `p_values` |
| `company_required`, `deal_name_required` | 22023 | `create_deal` could not tell which company, or the company has no name | Pass an enrollment or company (and a `name`) |

### Outreach

| Code | Class | Meaning | What to do |
|---|---|---|---|
| `empty_placeholder` | 22023 | `draft_message`: a placeholder of the template has no value for this lead; `details` = the missing keys, comma-separated | Fill the fields (e.g. `set_fields`) and draft again |
| `no_recipient` | 22023 | The lead has no contact with an email | Pick a contact (`pick_contact`) |
| `recipient_suppressed` | 22023 | The contact's email, its phone, the email's domain or one of the company's website domains is on the do-not-contact list | Do not contact; see [Do-not-contact](../data-model/do-not-contact.md) |
| `no_active_template` | 22023 | The step's template has no active version | `activate_template` |
| `no_email_step` | 22023 | The campaign has no (next) email step, or the given step is not an email step | Add steps with `save_sequence_steps` |
| `message_status_conflict` | 22023 | The message is not in a status this action accepts (e.g. approving a sent message); `details` = the current status | Reload the message |
| `sender_identity_required` | 22023 | `create_campaign` without `sender_identity_id`; or a message without a sender | Pass `sender_identity_id`, or set the campaign's sender |
| `send_at_in_past` | 22023 | `schedule_message` with a time in the past | Send a future time, or `send_now` |
| `send_in_progress` | 55000 | The worker is sending this message right now, so it cannot be changed | Retry in a few seconds; it is probably sent by then |

### Crawling, enrichment and sources

| Code | Class | Meaning | What to do |
|---|---|---|---|
| `enricher_disabled` | 22023 | `run_enricher` on a disabled enricher | Enable it with `save_enricher` |
| `enricher_not_found`, `scrape_profile_not_found`, `signal_not_found` | P0002 | Wrong id | Read ids from the config views |
| `maps_enricher_missing` | 22023 | `maps_search` but no enabled Maps enricher | Add one ([Maps search](../lead-sources/maps-search.md)) |
| `maps_search_already_queued` | 22023 | The same query, location and campaign is already queued or running | Wait for it to finish |
| `query_required` | 22023 | `maps_search` without a query | Send `p_query` |
| `invalid_profile_config` | 22023 | Scrape profile JSON does not match its schema | See [Scrape profiles](../crawling-enrichment/scrape-profiles.md) |
| `default_scrape_profile_required` | 22023 | The workspace would be left without a default profile | Keep one profile `is_default` |
| `field_used_by_signal` | 22023 | A signal fills this field, so it must stay a boolean company field | Change or remove the signal first |
| `webhook_not_manual` | 22023 | `trigger_webhook` on a webhook that listens to an event | Only `manual` webhooks can be triggered |
| `message_too_long` | 22023 | Website form: the message text is too long | Shorten it |

Worker-only codes (`lease_lost` is 42501, `invalid_lease`, `job_not_running`, `field_not_writable`, `invalid_raw_path`, …) are handled by the worker and show up, if at all, as a job's `last_error` in the `jobs` view ([Jobs and the worker](../events-automation/jobs-worker.md)).

## Handling errors in a client

| `code` | Client reaction |
|---|---|
| `22023` | Show the message (in your own words) next to the action; do not retry the same call |
| `42501` | Sign the user in again, or explain the role limit |
| `P0002` | Reload the list; the record is gone |
| `55000` | Retry after a short wait |
| `PGRST301`, `PGRST303` | Refresh the access token and retry once |

## Good to know

:::tip
Keep a table of the messages your UI expects and their user-facing text. The codes are part of the `api_v1` contract: new ones can appear, existing ones are not renamed within the version.
:::

:::warning
Background work does not fail your call: `queue_crawl`, `run_enricher` and `approve_message` succeed when the job is queued. If the job later fails, it shows in the `jobs` view and in `campaign_board.latest_jobs`, not as an API error.
:::

## Related

- [Calling the API](./calling-the-api.md)
- [Building a UI: views and RPCs per step](./ui-daily-flow.md)
- [Jobs and the worker](../events-automation/jobs-worker.md)
