---
title: "Events"
sidebar_position: 3
description: "Every event name, its payload JSON, and which API call, job or schedule emits it."
---

# Events

:::tip TL;DR
There are 15 named events. Each is recorded once on the timeline, broadcast on Realtime, and delivered to every webhook that listens to it. Their names and payload keys are a stable contract: keys may be added, never removed or renamed.
:::

## When you need this

When you build an automation (an n8n flow, a Slack alert, a sync to another system) or a live UI, you pick events from this list and read their payload. The same payload arrives in all three places:

| Where | What you get |
|---|---|
| [Timeline](timeline.md) | `payload` column of the `timeline` view |
| [Webhook](webhooks.md) | `data` inside the delivery body |
| [Realtime](realtime.md) | `payload.payload` of the broadcast message |

## How it works

An event is recorded inside the same database transaction as the change itself. If the change is rolled back, no event exists. A call that changes nothing (moving a lead to the stage it is already in, saving the same field value) records nothing.

Payloads carry ids, not whole records. Read the details you need from the API (for example `company_detail?id=eq.<company_id>`) when the event arrives.

## Every event

### `company.created`

A new company was created. Emitted by `upsert_company` (only when no existing company matched), by the [website form](../lead-sources/website-form.md), and by a [Maps search](../lead-sources/maps-search.md) job.

```json
{ "company_id": "7c1e2f40-5a8b-4c3d-9e1f-2a3b4c5d6e7f", "source": "maps search" }
```

`source` is the `source` value the company was created with: `"maps search"`, `"website form"`, whatever your API import passed, or `null`.

### `company.merged`

Emitted by `merge_companies`. `company_id` is the company that is kept, `merged_company_id` the one merged into it.

```json
{ "company_id": "7c1e2f40-5a8b-4c3d-9e1f-2a3b4c5d6e7f", "merged_company_id": "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d" }
```

### `contact.picked`

A contact was chosen for a company (it becomes the primary contact). Emitted by `pick_contact`.

```json
{
  "company_id": "7c1e2f40-5a8b-4c3d-9e1f-2a3b4c5d6e7f",
  "contact_id": "a2d4e6f8-1b3c-4d5e-8f9a-0b1c2d3e4f5a",
  "source_url": "https://pelda-webshop.hu/kapcsolat"
}
```

### `fields.changed`

The shown value of one or more fields changed. Emitted by `set_fields` and every other write of field values: crawl results, AI and registry enrichers, signal backfills, the website form, imports. `changes` lists only the fields whose shown value changed; `from` or `to` is `null` when the field was empty before or is cleared.

```json
{
  "entity": "company",
  "id": "7c1e2f40-5a8b-4c3d-9e1f-2a3b4c5d6e7f",
  "source": "crawl",
  "changes": {
    "has_webshop": { "from": null, "to": true },
    "webshop_engine": { "from": null, "to": "shoprenter" }
  }
}
```

| Key | Meaning |
|---|---|
| `entity` | `company`, `contact`, `enrollment` or `deal` |
| `id` | The record id |
| `source` | Who wrote it: `manual`, `derived`, `registry`, `ai`, `crawl` or `form` (see [fields and facts](../data-model/fields-facts.md)) |
| `changes` | `{ field_key: { from, to } }` |

### `enrollment.created`

A company or contact became a lead in a campaign. Emitted by `enroll`, by the website form (when it names a campaign) and by a Maps search started with a campaign. `stage_key` and `outcome_reason` are already the result of the [qualification rules](../campaigns/qualification-rules.md) at that moment.

```json
{
  "enrollment_id": "e9f8a7b6-c5d4-4e3f-a2b1-0c9d8e7f6a5b",
  "campaign_id": "5d6e7f80-9a0b-4c1d-8e2f-3a4b5c6d7e8f",
  "company_id": "7c1e2f40-5a8b-4c3d-9e1f-2a3b4c5d6e7f",
  "contact_id": null,
  "stage_key": "new",
  "outcome_reason": null,
  "source": "manual"
}
```

`source` is the `p_source` of `enroll` (default `"manual"`), `"website form"` or `"maps search"`.

### `enrollment.stage_changed`

A lead moved to another stage, or stayed in its stage with a new reason. Emitted by `move_stage`, by qualification rules and automatic stages (when crawl, registry or AI data arrives), and by the campaign settings `stage_on_sent`, `stage_on_reply` and `stage_on_deal`.

```json
{
  "enrollment_id": "e9f8a7b6-c5d4-4e3f-a2b1-0c9d8e7f6a5b",
  "campaign_id": "5d6e7f80-9a0b-4c1d-8e2f-3a4b5c6d7e8f",
  "from_stage_key": "new",
  "to_stage_key": "needs_check",
  "reason": "missing data"
}
```

`reason` is the `p_reason` of `move_stage` or the `outcome_reason` of the rule that moved it. For a move made by `stage_on_sent`, `stage_on_reply` or `stage_on_deal`, `reason` is the lead's existing `outcome_reason`; these settings only move a lead forward (to a later stage) and only from an open stage.

### `message.drafted`

An email draft was created from a template. Emitted by `draft_message` and by the `schedule-due-steps` schedule when a sequence step comes due.

```json
{
  "message_id": "4f5e6d7c-8b9a-4a0b-9c1d-2e3f4a5b6c7d",
  "enrollment_id": "e9f8a7b6-c5d4-4e3f-a2b1-0c9d8e7f6a5b",
  "step_id": "b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e",
  "template_id": "c3d4e5f6-a7b8-4c9d-8e0f-1a2b3c4d5e6f"
}
```

### `message.sent`

An email went out. Emitted when a `send` job completes (`send_now`, `schedule_message`, scheduled campaigns), when a Gmail sync finds that a Gmail draft of ours was sent from the mailbox, and by `mark_sent`.

```json
{
  "message_id": "4f5e6d7c-8b9a-4a0b-9c1d-2e3f4a5b6c7d",
  "enrollment_id": "e9f8a7b6-c5d4-4e3f-a2b1-0c9d8e7f6a5b",
  "delivery": "app_send",
  "sent_at": "2026-12-04T10:15:00Z"
}
```

`delivery` is the message's delivery mode: `app_send` (sent by the worker) or `gmail_draft` (a Gmail draft, sent from the mailbox). `mark_sent` keeps whatever delivery the message already had; it is `null` only for a message that never had one (a draft marked as sent directly).

### `message.received`

An incoming email was matched to a lead, a known contact or one of our threads. Emitted by the `sync` job. A reply stops the lead's sequence.

```json
{
  "message_id": "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
  "enrollment_id": "e9f8a7b6-c5d4-4e3f-a2b1-0c9d8e7f6a5b",
  "sender_identity_id": "d4e5f6a7-b8c9-4d0e-9f1a-2b3c4d5e6f7a",
  "thread_id": "18c2f3a4b5d6e7f8"
}
```

`enrollment_id` is `null` when the mail belongs to a known contact but to no lead.

### `task.due`

A task reached its due time. Emitted by the `emit-due-tasks` schedule (every 5 minutes), so it can arrive up to 5 minutes late. It fires **once per task, ever**: moving the due time after it fired does not fire it again, and a task marked done before its due time never fires.

```json
{
  "task_id": "f6a7b8c9-d0e1-4f2a-8b3c-4d5e6f7a8b9c",
  "kind": "call",
  "due_at": "2026-12-04T09:00:00Z",
  "owner_id": null
}
```

### `deal.created`

Emitted by `create_deal`.

```json
{
  "deal_id": "0a1b2c3d-4e5f-4a6b-9c7d-8e9f0a1b2c3d",
  "company_id": "7c1e2f40-5a8b-4c3d-9e1f-2a3b4c5d6e7f",
  "enrollment_id": "e9f8a7b6-c5d4-4e3f-a2b1-0c9d8e7f6a5b",
  "stage_key": "proposal",
  "value": 450000,
  "currency": "HUF"
}
```

### `deal.stage_changed`

Emitted by `move_deal` (open stages only).

```json
{ "deal_id": "0a1b2c3d-4e5f-4a6b-9c7d-8e9f0a1b2c3d", "from_stage_key": "proposal", "to_stage_key": "negotiation" }
```

### `deal.closed`

Emitted by `close_deal`. `stage_key` is the first won or lost stage of the pipeline.

```json
{ "deal_id": "0a1b2c3d-4e5f-4a6b-9c7d-8e9f0a1b2c3d", "won": false, "reason": "budget", "stage_key": "lost" }
```

### `crawl.finished`

A website crawl ended. Emitted when the worker saves a `crawl` job's result. `status` is `done`, `empty` or `failed`. A `done` crawl is followed by `fields.changed` (signals and facts), the enrichers that run after a crawl, and a re-run of the qualification rules. An `empty` or `failed` crawl also re-runs the rules (they can read `crawl_status`), so any crawl can be followed by `enrollment.stage_changed`.

```json
{
  "crawl_run_id": "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e",
  "company_id": "7c1e2f40-5a8b-4c3d-9e1f-2a3b4c5d6e7f",
  "presence_id": "8e9f0a1b-2c3d-4e4f-a5b6-c7d8e9f0a1b2",
  "status": "done"
}
```

### `job.dead`

A background job failed on every attempt and was given up. Emitted when the last retry fails, or when a worker stops renewing the lease on the last attempt. A job that fails *without* retry (status `failed`) does not emit it. See [jobs and the worker](jobs-worker.md).

```json
{
  "job_id": "6c7d8e9f-0a1b-4c2d-8e3f-4a5b6c7d8e9f",
  "kind": "crawl",
  "last_error": "lease_expired",
  "attempts": 5
}
```

:::note
A dead `webhook` delivery job is recorded on the timeline and on Realtime, but it is never sent to `job.dead` webhooks, so a broken endpoint cannot trigger an endless chain of deliveries.
:::

## Notes are not events

Notes (`type = "note"`) share the timeline and Realtime, but they have no webhooks. Payload:

```json
{ "text": "Called Anna, she wants a demo next week." }
```

A note made from a website form submission also has `"source": "website form"`.

## Do it with the API

A webhook's `event` must be one of the 15 names above or `manual`; `save_webhook` refuses anything else with `unknown_event`. Past events are in the `timeline` view:

```http
GET /rest/v1/timeline?type=in.(message.received,deal.closed)&order=created_at.desc&limit=100
Accept-Profile: api_v1
```

## Good to know

:::tip
Build receivers so that unknown keys are ignored. New keys may appear in payloads; existing ones keep their meaning.
:::

:::warning
Events are at-least-once for webhooks (a delivery can be retried) and best-effort for Realtime (a disconnected client misses what happened meanwhile). When exact state matters, re-read the record from the API.
:::

## Related

- [The timeline](timeline.md)
- [Webhooks](webhooks.md)
- [Realtime](realtime.md)
- [Enrollments](../campaigns/enrollments.md), [Deals](../campaigns/deals.md)
- [Replies and follow-ups](../outreach/replies-follow-ups.md)
