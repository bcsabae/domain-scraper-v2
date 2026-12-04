---
title: "The timeline"
sidebar_position: 2
description: "Read the history of a company, contact, enrollment or deal from the timeline view, and add notes with add_note."
---

# The timeline

:::tip TL;DR
The `timeline` view lists every activity (events and notes) of the workspace. Filter it by `company_id`, `contact_id`, `enrollment_id` or `deal_id` to get the history of one record, and write notes with `add_note`.
:::

## When you need this

- A business owner opens a lead and wants to know what happened: when it was found, crawled, qualified, emailed, when the reply came.
- An integrator builds the "history" panel of a UI, or checks why a lead ended up in a stage.
- Anyone who wants to leave a note ("Called, interested") on a company, a contact, a lead or a deal.

## How it works

Each activity is one row with a `type`, a `payload` and links to the records it is about. The CRM writes them itself; you never insert activities directly (except notes, through `add_note`).

One activity can link to several records at once. An email sent to a lead links to the enrollment, its company and its contact, so it shows on all three histories:

| Activity | Linked to |
|---|---|
| `enrollment.*`, `message.*` | the enrollment, its company, its contact (when set) |
| `deal.*` | the deal and its company |
| `fields.changed` | the record whose fields changed (company, contact, enrollment or deal), plus its company |
| `company.created`, `company.merged`, `crawl.finished`, `job.dead` | the company (`job.dead` only when the job belonged to a company) |
| `contact.picked` | the company and the contact |
| `task.due` | whatever the task was created for |
| `note` | whatever you pass as subject in `add_note`, plus the company of that record |

Whenever an activity is about a contact, an enrollment or a deal that belongs to a company, its `company_id` is filled in automatically. So the company history (`timeline?company_id=eq.<id>`) shows everything about the company's contacts, leads and deals too, including their field changes and notes.

When two companies are merged, the history of the merged one moves to the company that is kept.

### Activity types

`type` is one of the 15 [event names](events.md) or `note`:

| Type | Meaning |
|---|---|
| `company.created` | A new company was added (API, website form, Maps search) |
| `company.merged` | Another company was merged into this one |
| `contact.picked` | A contact was chosen for the company |
| `fields.changed` | Shown field values changed (with `from` and `to` per field) |
| `enrollment.created` | The company or contact became a lead in a campaign |
| `enrollment.stage_changed` | The lead moved to another stage (by hand or by a rule) |
| `message.drafted` | An email draft was created |
| `message.sent` | An email went out |
| `message.received` | A reply or incoming email was matched |
| `task.due` | A task reached its due time |
| `deal.created`, `deal.stage_changed`, `deal.closed` | Sales pipeline changes |
| `crawl.finished` | A website crawl ended (`done`, `empty` or `failed`) |
| `job.dead` | A background job gave up after all its attempts |
| `note` | A free-text note (by `add_note`, or the message of a website form submission) |

### Columns

```json
{
  "id": "3b5f0c2e-8d41-4a9e-b7a2-1f0d9c6e2a71",
  "company_id": "7c1e2f40-5a8b-4c3d-9e1f-2a3b4c5d6e7f",
  "contact_id": "a2d4e6f8-1b3c-4d5e-8f9a-0b1c2d3e4f5a",
  "enrollment_id": "e9f8a7b6-c5d4-4e3f-a2b1-0c9d8e7f6a5b",
  "deal_id": null,
  "type": "enrollment.stage_changed",
  "payload": {
    "enrollment_id": "e9f8a7b6-c5d4-4e3f-a2b1-0c9d8e7f6a5b",
    "campaign_id": "5d6e7f80-9a0b-4c1d-8e2f-3a4b5c6d7e8f",
    "from_stage_key": "new",
    "to_stage_key": "needs_check",
    "reason": "missing data"
  },
  "actor_kind": "enricher",
  "actor_user_id": "0f1e2d3c-4b5a-4968-8776-655443322110",
  "created_at": "2026-12-04T09:41:12.318Z"
}
```

| Column | Meaning |
|---|---|
| `id` | The activity id (webhook deliveries carry it as `activity_id`) |
| `company_id`, `contact_id`, `enrollment_id`, `deal_id` | The records this activity is about; `null` when it is not about that kind of record |
| `type` | Event name or `note` |
| `payload` | The event payload ([Events](events.md) lists every shape); for a note `{ "text": "..." }` |
| `actor_kind` | `user` (a person or an integration login made the API call), `enricher` (the worker, while finishing a job) or `system` (a pg_cron schedule) |
| `actor_user_id` | The login that made the call; `null` for `system` |
| `created_at` | When it happened |

## Configure it

There is nothing to configure: every change is recorded. To add your own entries, write notes. A note takes a **subject** object that names one or more records, and a text:

```json
{
  "p_subject": {
    "company_id": "7c1e2f40-5a8b-4c3d-9e1f-2a3b4c5d6e7f",
    "contact_id": "a2d4e6f8-1b3c-4d5e-8f9a-0b1c2d3e4f5a"
  },
  "p_text": "Called Anna, she wants a demo next week."
}
```

| Key | Meaning |
|---|---|
| `p_subject` | Any of `company_id`, `contact_id`, `enrollment_id`, `deal_id`. At least one; each must exist in your workspace. When you name several, they must belong together (the contact belongs to that company, and so on). Usually one is enough: the company is added automatically |
| `p_text` | The note text; must not be empty |

## Do it with the API

History of one company, newest first:

```http
GET /rest/v1/timeline?company_id=eq.7c1e2f40-5a8b-4c3d-9e1f-2a3b4c5d6e7f&order=created_at.desc&limit=50
Accept-Profile: api_v1
```

Only the stage changes of one lead:

```http
GET /rest/v1/timeline?enrollment_id=eq.e9f8a7b6-c5d4-4e3f-a2b1-0c9d8e7f6a5b&type=eq.enrollment.stage_changed&order=created_at
Accept-Profile: api_v1
```

Long histories: page with `limit` and `offset` (or a `Range: 0-49` header), always with a fixed `order`:

```http
GET /rest/v1/timeline?company_id=eq.7c1e2f40-5a8b-4c3d-9e1f-2a3b4c5d6e7f&order=created_at.desc,id&limit=50&offset=50
Accept-Profile: api_v1
```

Everything that failed in the background today:

```http
GET /rest/v1/timeline?type=eq.job.dead&created_at=gte.2026-12-04T00:00:00Z&order=created_at.desc
Accept-Profile: api_v1
```

Add a note:

```http
POST /rest/v1/rpc/add_note
Content-Profile: api_v1
Content-Type: application/json

{
  "p_subject": { "enrollment_id": "e9f8a7b6-c5d4-4e3f-a2b1-0c9d8e7f6a5b" },
  "p_text": "Replied by phone, asked for pricing."
}
```

It returns the new activity id as a JSON string. Errors you can get:

| Code | Meaning |
|---|---|
| `note_text_required` | `p_text` is empty or blank |
| `subject_required` | `p_subject` is `{}` |
| `subject_must_be_object` | `p_subject` is not a JSON object |
| `company_not_found`, `contact_not_found`, `enrollment_not_found`, `deal_not_found` | That id does not exist in your workspace |
| `company_merged`, `contact_merged` | The record was merged into another one; use the kept record |
| `unknown_entity` | A key that is not one of the four above |
| A database constraint error (not a named code) | The records do not belong together (for example a contact of another company), or you used a key without `_id` (`company` instead of `company_id`): it passes the first check, then the note is refused |

The `enrollment_detail` view also carries the timeline of one lead as a `timeline` array (newest first), and `companies.last_activity_at` tells you when anything last happened to a company. See the [API overview](../api/overview.md).

## Good to know

:::tip
The timeline is the same data that Realtime broadcasts. Load the history once with the view, then append what arrives on the [Realtime](realtime.md) channel.
:::

:::warning
Always use the `_id` keys in `p_subject` (`company_id`, not `company`). Notes cannot be edited or deleted through the API, and they do not trigger webhooks.
:::

:::note
`fields.changed` is recorded only when the value you see actually changes. Saving the same value again, or a lower-priority source writing under a manual value, records nothing. See [fields and facts](../data-model/fields-facts.md).
:::

## Related

- [Events](events.md): the payload of every activity type
- [Realtime](realtime.md)
- [Enrollments](../campaigns/enrollments.md)
- [Companies and contacts](../data-model/companies-contacts.md)
