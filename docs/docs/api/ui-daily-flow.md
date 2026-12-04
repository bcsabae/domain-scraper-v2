---
title: "Building a UI: views and RPCs per step"
sidebar_position: 4
description: "For each step of the daily work (find, triage, lead review, outreach, deals) and each configuration screen: which views to read and which RPCs to call."
---

# Building a UI: views and RPCs per step

:::tip TL;DR
A walk through the daily flow (sign in, campaigns, find, triage, lead review, outreach queue, deals, company page, tasks, configuration, jobs) with the views a screen reads and the RPCs its buttons call, one realistic request each. Use it as the blueprint for your own UI or n8n flows.
:::

## When you need this

You are building a UI (or a set of automations) on top of the CRM. v1 ships no UI; this page walks through the screens such a UI typically has and the API calls behind each. All calls are written in the short form; add the auth headers from [Calling the API](./calling-the-api.md).

## How the flow fits together

```mermaid
flowchart LR
  S[Sign in &<br/>pick workspace] --> C[Campaigns]
  C --> F[Find<br/>maps_search]
  F --> T[Triage<br/>campaign_board]
  T --> R[Lead review<br/>company_detail, crawl_runs, facts]
  R -->|qualify| O[Outreach queue<br/>inbox]
  O -->|reply / meeting| D[Deals<br/>deal_board]
  W[Worker jobs] -. crawl, registry, AI .-> T
  RT[Realtime events] -. refresh .-> T & O & D
```

## 1. Sign in and pick a workspace

Sign in with the password grant ([Calling the API](./calling-the-api.md#sign-in)), then list the workspaces:

```http
GET /rest/v1/workspaces?select=id,name,role,settings
Accept-Profile: api_v1
```

If there is more than one, let the user choose and send `x-workspace-id` on every call from then on: every view except `workspaces` needs it for a login with several workspaces, just like the RPCs. Keep `role`: show owner-only actions only to an `owner` (they are marked **Owner only** in the [RPC list](./overview.md#all-rpcs)). `members` lists the people for owner pickers:

```http
GET /rest/v1/members?select=user_id,email,role&deactivated_at=is.null&role=in.(owner,member)
Accept-Profile: api_v1
```

## 2. Campaigns overview

One row per campaign with the funnel counts.

```http
GET /rest/v1/campaigns?select=id,name,status,enrolled_count,crawled_count,contacted_count,replied_count,stage_counts&archived_at=is.null&order=created_at.desc
Accept-Profile: api_v1
```

```json
[
  {
    "id": "9d4e2b71-0c3a-4f8e-b6a2-5e1f7c9d0a13",
    "name": "Budapest webshops, winter",
    "status": "active",
    "enrolled_count": 412,
    "crawled_count": 388,
    "contacted_count": 57,
    "replied_count": 9,
    "stage_counts": { "new": 12, "strong": 96, "needs_check": 41, "qualified": 23, "contacted": 48, "replied": 6, "meeting": 3, "handed_to_sales": 0, "dead": 151, "disqualified": 29, "alternative_services": 3 }
  }
]
```

`stage_counts` is keyed by stage key; read `stages?pipeline_id=eq.<id>&order=position` for labels and order. New campaign: `create_campaign`; edit: `update_campaign` ([Campaigns](../campaigns/campaigns.md)).

## 3. Find: Maps search into a campaign

```http
POST /rest/v1/rpc/maps_search
Content-Profile: api_v1
Content-Type: application/json

{ "p_query": "webshop", "p_location": "Szeged", "p_campaign_id": "9d4e2b71-0c3a-4f8e-b6a2-5e1f7c9d0a13" }
```

It returns the job id (`"1f0e…"`). The worker runs the search; each result becomes a company (or matches an existing one) and is enrolled in the campaign, and enrolling queues a crawl for companies never crawled. Show progress by reading the job:

```http
GET /rest/v1/jobs?id=eq.1f0e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b&select=status,last_error,result
Accept-Profile: api_v1
```

To mark "already known" companies, look at `company_detail.enrollments` (other campaigns) for the new rows. Other sources: [Website form](../lead-sources/website-form.md), [API import](../lead-sources/api-import.md) (`upsert_company` + `enroll`).

## 4. Triage: the campaign board

The leads of one campaign, sorted into stages by the qualification rules as crawl, registry and AI data arrive.

```http
GET /rest/v1/campaign_board?campaign_id=eq.9d4e2b71-0c3a-4f8e-b6a2-5e1f7c9d0a13&select=id,company_id,company_name,domain,contact_email,stage_key,stage_label,stage_is_automatic,outcome_reason,crawl_status,crawl_error,latest_jobs,latest_enrichments,company_attributes&order=stage_position,company_name&limit=100
Accept-Profile: api_v1
```

One row:

```json
{
  "id": "e4a1c2d3-5b6f-4a7e-8c9d-0f1e2a3b4c5d",
  "company_id": "0b6f3d2a-8c41-4e7b-9f10-2a3b4c5d6e7f",
  "company_name": "Példa Webáruház Kft.",
  "domain": "peldawebaruhaz.hu",
  "contact_email": null,
  "stage_key": "strong",
  "stage_label": "Strong",
  "stage_is_automatic": true,
  "outcome_reason": null,
  "crawl_status": "done",
  "crawl_error": null,
  "latest_jobs": { "crawl": { "status": "done", "last_error": null, "updated_at": "2026-12-04T09:12:44Z" } },
  "latest_enrichments": {
    "5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d": { "name": "Hungarian company registry (beszamolo)", "kind": "registry", "status": "done", "last_error": null, "updated_at": "2026-12-04T09:13:02Z" },
    "6b7c8d9e-0f1a-4b2c-9d3e-4f5a6b7c8d9e": { "name": "Lead qualifier", "kind": "ai_prompt", "status": "failed", "last_error": "provider_timeout", "updated_at": "2026-12-04T09:14:30Z" }
  },
  "company_attributes": { "brand_name": "Példa Webáruház", "has_webshop": true, "webshop_engine": "shoprenter", "revenue": 84000000 }
}
```

- Tabs per stage: filter `stage_key=eq.strong`, `stage_key=eq.needs_check`, `stage_key=eq.dead`.
- Per-lead job status: `latest_jobs` (crawl, send, …) and `latest_enrichments` (registry, each AI prompt) with the last error.
- Saved column presets: the campaign's `view` JSON (`update_campaign` with `{"view": {…}}`).
- Bulk actions: `move_stage` per lead, `queue_crawl` / `run_enricher` with many company ids.

Details: [Enrollments](../campaigns/enrollments.md), [Qualification rules](../campaigns/qualification-rules.md).

## 5. Lead review

One lead at a time: screenshot left, decision card right.

**Read**

```http
GET /rest/v1/company_detail?id=eq.0b6f3d2a-8c41-4e7b-9f10-2a3b4c5d6e7f
Accept-Profile: api_v1
Accept: application/vnd.pgrst.object+json
```

It has `presences` (website, Maps), `contacts`, `enrollments`, `deals`, `attributes` (the winning field values) and `latest_crawl` with `screenshots` (`[{ "url", "kind": "home", "path": "<workspace>/<job>/home.jpg", "w", "h" }]`). The images are in the Storage bucket `crawls`; a member can load them with the same token:

```http
POST /storage/v1/object/sign/crawls/3f2a8c10-6b1d-4e0f-8a55-0c9e7d1b2a44/8e7d6c5b-4a39-4281-9f0e-1d2c3b4a5968/home.jpg
Content-Type: application/json

{ "expiresIn": 3600 }
```

```json
{ "signedURL": "/object/sign/crawls/3f2a8c10-6b1d-4e0f-8a55-0c9e7d1b2a44/8e7d6c5b-4a39-4281-9f0e-1d2c3b4a5968/home.jpg?token=eyJhbGciOiJIUzI1NiIs…" }
```

The `signedURL` is relative to `/storage/v1`, so the image URL is `http://127.0.0.1:54321/storage/v1` + `signedURL`. Put that in an `<img src>`: it needs no headers and works until `expiresIn` seconds have passed. Alternatively, fetch `GET /storage/v1/object/authenticated/crawls/<path>` with the usual `apikey` and `Authorization` headers.

Found emails for the contact picker are in the crawl's `extracts` (`contacts` = named addresses with the page they were found on, `generic_contacts` = info@ and similar; phone checks add their own key, e.g. `hu.phones`):

```http
GET /rest/v1/crawl_runs?company_id=eq.0b6f3d2a-8c41-4e7b-9f10-2a3b4c5d6e7f&select=id,status,error,signals,extracts,finished_at&order=created_at.desc&limit=1
Accept-Profile: api_v1
```

Where a value came from (registry, AI, crawl, manual) and its history:

```http
GET /rest/v1/facts?subject_id=eq.0b6f3d2a-8c41-4e7b-9f10-2a3b4c5d6e7f&retracted_at=is.null&select=field_key,value,source,source_url,observed_at&order=field_key,priority.desc
Accept-Profile: api_v1
```

**Act**

Pick a contact ("select this"):

```http
POST /rest/v1/rpc/pick_contact
Content-Profile: api_v1
Content-Type: application/json

{
  "p_company_id": "0b6f3d2a-8c41-4e7b-9f10-2a3b4c5d6e7f",
  "p_email": "kovacs.anna@peldawebaruhaz.hu",
  "p_phone": "+36301234567",
  "p_name": "Kovács Anna",
  "p_source_url": "https://peldawebaruhaz.hu/kapcsolat"
}
```

Correct the brand name, greeting or legal name (a manual value beats registry, AI and crawl):

```http
POST /rest/v1/rpc/set_fields
Content-Profile: api_v1
Content-Type: application/json

{
  "p_entity": "company",
  "p_id": "0b6f3d2a-8c41-4e7b-9f10-2a3b4c5d6e7f",
  "p_values": { "brand_name": "Példa Webáruház", "greeting_name": "Anna" }
}
```

Decide: Qualify, Disqualify with a reason, or Alternative services:

```http
POST /rest/v1/rpc/move_stage
Content-Profile: api_v1
Content-Type: application/json

{ "p_enrollment_id": "e4a1c2d3-5b6f-4a7e-8c9d-0f1e2a3b4c5d", "p_stage_key": "disqualified", "p_reason": "marketplace only, no own shop" }
```

Re-run the registry lookup (after fixing the tax number), or any other enricher:

```http
POST /rest/v1/rpc/run_enricher
Content-Profile: api_v1
Content-Type: application/json

{ "p_enricher_id": "5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d", "p_company_ids": ["0b6f3d2a-8c41-4e7b-9f10-2a3b4c5d6e7f"] }
```

It returns how many jobs were queued: `0` means one is already queued, the enricher's condition does not match, or it already succeeded for this company within its `refresh_after` (`"180 days"` for the hu-webshop registry enricher). There is no force option. Within that window, either type the correct values yourself with `set_fields` (a manual value beats the registry anyway), or lower the enricher's `refresh_after` with `save_enricher`, re-run, and set it back. A changed tax or registration number is looked up fresh, because the shared registry cache is keyed by the number. A re-crawl is `queue_crawl` with the same company id. Then go to the next lead (next row of the board).

Details: [Companies and contacts](../data-model/companies-contacts.md), [Fields and facts](../data-model/fields-facts.md), [Registry lookup](../crawling-enrichment/registry-lookup.md).

## 6. Outreach queue

Drafts to review, scheduled and sent messages, replies.

Generate drafts for qualified leads (one call per lead; it is idempotent per step):

```http
POST /rest/v1/rpc/draft_message
Content-Profile: api_v1
Content-Type: application/json

{ "p_enrollment_id": "e4a1c2d3-5b6f-4a7e-8c9d-0f1e2a3b4c5d" }
```

Returns the message id, or `empty_placeholder` (with the missing keys in `details`), `no_recipient`, `recipient_suppressed`. Then read the queue:

```http
GET /rest/v1/inbox?campaign_id=eq.9d4e2b71-0c3a-4f8e-b6a2-5e1f7c9d0a13&direction=eq.out&status=in.(draft,approved,scheduled)&select=id,enrollment_id,company_name,contact_name,to_email,subject,body,status,delivery,scheduled_at&order=created_at
Accept-Profile: api_v1
```

Replies to read: `inbox?direction=eq.in&order=created_at.desc`. Follow-ups due appear by themselves as new drafts (or call tasks) when the sequence delay passes.

Act on a draft:

| Button | RPC | Effect |
|---|---|---|
| Approve | `approve_message` | Does the campaign's `default_send_mode`: Gmail draft (`draft_only`) or a scheduled send (`scheduled`) |
| Create Gmail draft | `create_gmail_draft` | The worker puts it into Gmail's drafts |
| Send now | `send_now` | The worker sends it |
| Schedule | `schedule_message` | Sends at the given time |
| Unschedule | `unschedule_message` | Back to approved |
| I sent it myself | `mark_sent` | Records it as sent |

```http
POST /rest/v1/rpc/schedule_message
Content-Profile: api_v1
Content-Type: application/json

{ "p_message_id": "c3d4e5f6-a7b8-4c9d-8e0f-1a2b3c4d5e6f", "p_send_at": "2026-12-07T08:30:00+01:00" }
```

Editing a draft's text is not an RPC in v1: change the fields or the template and draft again. Details: [Templates and sequences](../outreach/templates-sequences.md), [Mailboxes and sending](../outreach/mailboxes-sending.md), [Replies and follow-ups](../outreach/replies-follow-ups.md).

## 7. Pipeline and deals

```http
GET /rest/v1/deal_board?closed_at=is.null&select=id,name,company_name,stage_key,stage_label,value,currency,expected_close,owner_id&order=stage_position,expected_close.nullslast
Accept-Profile: api_v1
```

Hand a lead to sales (from the outreach board):

```http
POST /rest/v1/rpc/create_deal
Content-Profile: api_v1
Content-Type: application/json

{
  "p_enrollment_id": "e4a1c2d3-5b6f-4a7e-8c9d-0f1e2a3b4c5d",
  "p_company_id": null,
  "p_values": { "name": "Példa Webáruház – webshop redesign", "value": 1200000, "currency": "HUF", "expected_close": "2027-01-31" }
}
```

Move it along, then close it:

```http
POST /rest/v1/rpc/move_deal
Content-Profile: api_v1
Content-Type: application/json

{ "p_deal_id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d", "p_stage_key": "negotiation" }
```

```http
POST /rest/v1/rpc/close_deal
Content-Profile: api_v1
Content-Type: application/json

{ "p_deal_id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d", "p_won": false, "p_reason": "budget" }
```

Details: [Deals](../campaigns/deals.md).

## 8. Company page

Everything about one company: `company_detail` (as in lead review), all its contacts (`contacts?company_id=eq.<id>`), its messages (`inbox?company_id=eq.<id>`), its fact history (`facts?subject_id=eq.<id>`) and its timeline:

```http
GET /rest/v1/timeline?company_id=eq.0b6f3d2a-8c41-4e7b-9f10-2a3b4c5d6e7f&select=type,payload,actor_kind,created_at&order=created_at.desc&limit=50
Accept-Profile: api_v1
```

Add a note:

```http
POST /rest/v1/rpc/add_note
Content-Profile: api_v1
Content-Type: application/json

{ "p_subject": { "company_id": "0b6f3d2a-8c41-4e7b-9f10-2a3b4c5d6e7f" }, "p_text": "Called, call back after the holidays" }
```

Other actions: `assign_owner`, `archive` / `restore`, `merge_companies`, `add_suppression`, and (owner only) `erase_company`. Details: [Companies and contacts](../data-model/companies-contacts.md), [Timeline](../events-automation/timeline.md).

## 9. Tasks

```http
GET /rest/v1/my_tasks?is_mine=eq.true&select=id,kind,due_at,notes,company_name,contact_name,enrollment_id&order=due_at
Accept-Profile: api_v1
```

Create (kinds `call`, `meeting`, `todo`; the subject is a company, contact, enrollment or deal) and complete:

```http
POST /rest/v1/rpc/create_task
Content-Profile: api_v1
Content-Type: application/json

{ "p_subject": { "enrollment_id": "e4a1c2d3-5b6f-4a7e-8c9d-0f1e2a3b4c5d" }, "p_kind": "call", "p_due_at": "2026-12-08T10:00:00+01:00", "p_notes": "Ask about the cart plugin" }
```

```http
POST /rest/v1/rpc/complete_task
Content-Profile: api_v1
Content-Type: application/json

{ "p_id": "d4e5f6a7-b8c9-4d0e-9f1a-2b3c4d5e6f70" }
```

Follow-up steps of channel `call` create call tasks by themselves; due tasks raise the `task.due` event.

## 10. Configuration screens

Each configuration screen reads one view and saves with one RPC. All of them take the JSON described on the linked page.

| Screen | Read | Save | Page |
|---|---|---|---|
| Campaign setup | `campaigns`, `pipelines`, `stages`, `sequence_steps`, `qualification_rules` | `create_campaign`, `update_campaign`, `save_pipeline`, `save_sequence_steps`, `save_qualification_rules` | [Campaigns](../campaigns/campaigns.md) |
| Fields | `field_definitions` | `define_field`, `update_field` | [Fields and facts](../data-model/fields-facts.md) |
| Signals | `signals` | `save_signal`, `backfill_signal` | [Signals](../crawling-enrichment/signals.md) |
| Scrape profiles | `scrape_profiles` | `save_scrape_profile` | [Scrape profiles](../crawling-enrichment/scrape-profiles.md) |
| AI prompts and enrichers | `enrichers` | `save_enricher`, `run_enricher` (test on one company) | [AI enrichers](../crawling-enrichment/ai-enrichers.md) |
| Templates | `templates` (with `placeholders`) | `save_template`, `activate_template` | [Templates and sequences](../outreach/templates-sequences.md) |
| Mailboxes | `sender_identities` (`connected`) | `save_mail_account`, `save_sender_identity`, `start_mailbox_connect` (owner) | [Mailboxes and sending](../outreach/mailboxes-sending.md) |
| Do-not-contact | `suppressions` | `add_suppression`, `remove_suppression` (owner) | [Do-not-contact](../data-model/do-not-contact.md) |
| Webhooks | `webhooks` | `save_webhook`, `delete_webhook`, `store_secret` (owner), `trigger_webhook` | [Webhooks](../events-automation/webhooks.md) |
| Segments | `segments` | `save_segment`, `add_to_segment`, `remove_from_segment`, `segment_companies` | [Companies and contacts](../data-model/companies-contacts.md) |
| Workspace | `workspaces` | `update_workspace_settings`, `rotate_ingest_key` (owner) | [Workspaces and access](../data-model/workspaces-access.md) |

Example, a new template version:

```http
POST /rest/v1/rpc/save_template
Content-Profile: api_v1
Content-Type: application/json

{
  "p_values": {
    "key": "first_touch",
    "subject": "{{brand_name}} webshop",
    "body": "Kedves {{greeting_name}}!\n\nMegnéztem a {{brand_name}} webshopot…"
  }
}
```

## 11. Jobs

Where silent failures become visible.

```http
GET /rest/v1/jobs?status=in.(failed,dead)&select=id,kind,status,company_id,enricher_id,attempts,max_attempts,last_error,updated_at&order=updated_at.desc&limit=100
Accept-Profile: api_v1
```

Statuses: `queued`, `running`, `done`, `failed` (given up without a retry, e.g. a send to a suppressed address), `dead` (out of attempts; also raises `job.dead`), `cancelled`. A job that failed but will be retried is `queued` again, with its `last_error` and a later `run_after`; find those with `status=eq.queued&last_error=not.is.null`. There is no generic "retry this job" RPC; re-queue the work instead: `queue_crawl` for a crawl, `run_enricher` for registry or AI, `maps_search` again for a Maps search (it is refused only while the same search is still queued or running; do not use `run_enricher` on a Maps enricher, its jobs carry no query and fail with `query_required`), `backfill_signal` for a backfill, the delivery RPCs for a send. Details: [Jobs and the worker](../events-automation/jobs-worker.md).

## Keeping lists fresh with Realtime

Do not poll. Subscribe once to the private broadcast channel `workspace:<workspace_id>` with the user's token; every timeline activity arrives with its event name and the activity row (`id`, `type`, `payload`, `company_id`, `contact_id`, `enrollment_id`, `deal_id`, `actor_kind`, `created_at`).

| Event | Refresh |
|---|---|
| `enrollment.created`, `enrollment.stage_changed`, `crawl.finished`, `fields.changed` | Campaign board, lead review, campaign counts |
| `message.drafted`, `message.sent`, `message.received` | Outreach queue, inbox |
| `deal.created`, `deal.stage_changed`, `deal.closed` | Deal board |
| `task.due` | Tasks |
| `job.dead` | Jobs |
| `company.created`, `company.merged`, `contact.picked` | Company lists |

Re-read only the affected row (`campaign_board?id=eq.<enrollment_id>`) rather than the whole list. Job progress that does not produce an activity (a job going from queued to running) is not broadcast; refresh `jobs` on demand. Details: [Realtime](../events-automation/realtime.md).

## Good to know

:::tip
Build the lead review on `campaign_board` order: the next lead is the next row of the same filter. A board row has `company_id` for the detail calls and `id` (the enrollment) for `move_stage`, `draft_message` and `create_deal`.
:::

:::warning
`move_stage` into a manual stage takes the lead out of the rules' hands: rules only move leads in the first stage or in stages saved with `is_automatic: true`. Moving a lead back into an automatic stage lets the rules move it again on the next crawl or enrichment.
:::

:::warning
A login that belongs to several workspaces must send `x-workspace-id` on reads as well as RPCs; views then show only that workspace. Realtime topics and crawl files stay reachable for every workspace of the login, so subscribe and download for the selected one. See [Calling the API](./calling-the-api.md#choosing-the-workspace-x-workspace-id).
:::

## Related

- [Building on the API](./overview.md)
- [Calling the API](./calling-the-api.md)
- [Errors](./errors.md)
- [Tutorial](../tutorial.md)
