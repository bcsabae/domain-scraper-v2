---
title: "Campaigns"
sidebar_position: 2
description: "Create and configure a campaign: pipeline, sender identity, scrape profile, email sequence, default send mode and the settings JSON."
---

# Campaigns

:::tip TL;DR
A campaign bundles an outreach pipeline, a sender identity, an optional scrape profile, an email sequence, qualification rules and a small settings JSON; create it with `create_campaign`, change it with `update_campaign`, read it from the `campaigns` view.
:::

## When you need this

Every time you start a new batch of outreach (a niche, a region, a new offer). A business owner creates a campaign per target group; an integrator usually creates the first one for a client right after installing a [pack](../packs/overview.md), so that pipelines, a sender and a scrape profile already exist.

### Setup order

1. Install a pack, or call `save_pipeline` for an outreach and a sales pipeline (see [Pipelines and stages](pipelines-stages.md)) and `save_scrape_profile` for a default profile.
2. Connect the mailbox: `save_mail_account`, then `save_sender_identity` (see [Mailboxes and sending](../outreach/mailboxes-sending.md)).
3. `create_campaign` with the pipeline and the sender identity.
4. `save_qualification_rules` for the campaign (see [Qualification rules and triage](qualification-rules.md)).
5. Save the templates, then `save_sequence_steps` for the campaign (see [Templates and sequences](../outreach/templates-sequences.md)).
6. Fill it: `enroll` known companies, or run `maps_search` with the campaign id (see [Lead sources](../lead-sources/overview.md)).

## How it works

A campaign references things that exist on their own and can be shared by several campaigns:

| Part | Required | Created with | Read from |
|---|---|---|---|
| Outreach pipeline | yes | `save_pipeline` ([Pipelines and stages](pipelines-stages.md)) | `pipelines`, `stages` |
| Sender identity | yes | `save_mail_account` + `save_sender_identity` ([Mailboxes and sending](../outreach/mailboxes-sending.md)) | `sender_identities` |
| Scrape profile | no (the workspace default is used) | `save_scrape_profile` ([Scrape profiles](../crawling-enrichment/scrape-profiles.md)) | `scrape_profiles` |

And it owns things that belong only to it:

| Part | Set with | Page |
|---|---|---|
| Sequence steps (which template, after how many days) | `save_sequence_steps` | [Templates and sequences](../outreach/templates-sequences.md) |
| Qualification rules | `save_qualification_rules` | [Qualification rules and triage](qualification-rules.md) |
| Leads | `enroll`, Maps search, website form | [Enrollments (leads)](enrollments.md) |
| Campaign-only custom fields | `define_field` with a campaign | [Fields and facts](../data-model/fields-facts.md) |

Templates are not attached to the campaign directly: the campaign's **sequence steps** point at templates (`template_id`), and drafting always uses the active version of that template's key.

A campaign has a **status**:

| Status | What happens |
|---|---|
| `active` | Normal work. Due follow-ups are drafted or turned into tasks. |
| `paused` | Leads can still be enrolled by hand (`enroll`) and by Maps search, and moved. Due follow-ups wait until the campaign is active again. The website form does not enroll into it. |
| `finished` | No new leads (`enroll` fails with `campaign_closed`); follow-ups stop. |

Archiving (`archive` with entity `campaign`) has the same effect as `finished` and can be undone with `restore`.

When a Maps search for the campaign is still running while you finish or archive the campaign, the search job fails with `campaign_closed` when it saves its results.

### The website form target

The public website form enrolls new submissions into one campaign: the workspace setting `ingest_campaign_id`. It does so only while that campaign is `active` and not archived. For a paused, finished or archived campaign, the form still saves the company and the contact, but enrolls them nowhere. See [Website form](../lead-sources/website-form.md).

## Configure it

The `p_values` JSON of `create_campaign`:

```json
{
  "name": "HU building material webshops 2026 Q4",
  "pipeline_id": "3f6c1d2e-8a41-4b7e-9c55-0d2a6b1e7f10",
  "sender_identity_id": "9a2b7c4d-1e3f-4a5b-8c6d-7e8f9a0b1c2d",
  "scrape_profile_id": null,
  "default_send_mode": "draft_only",
  "status": "active",
  "view": {
    "columns": ["company_name", "domain", "crawl_status", "stage_label", "outcome_reason"],
    "sort": "stage_position"
  },
  "settings": {
    "stage_on_sent": "contacted",
    "stage_on_reply": "replied",
    "stage_on_deal": "handed_to_sales",
    "send_delay_minutes": 30
  }
}
```

| Key | Meaning | Default |
|---|---|---|
| `name` | Campaign name. Required, not blank. | none |
| `pipeline_id` | An **outreach** pipeline. Required. A sales pipeline is refused (`pipeline_kind_mismatch`). | none |
| `sender_identity_id` | The address emails go out from. Required. | none |
| `scrape_profile_id` | Scrape profile used for crawls this campaign starts. `null` = the workspace default profile. | `null` |
| `default_send_mode` | What approving a draft does, and whether follow-ups go out by themselves: `draft_only` or `scheduled`. | `draft_only` |
| `status` | `active`, `paused` or `finished`. | `active` |
| `view` | Free-form JSON object for a UI to remember column presets, sort and filters of this campaign. The platform stores it and never reads it. | `{}` |
| `settings` | The settings JSON below. | `{}` |

### `default_send_mode`

| Value | Approving a draft (`approve_message`) | A due follow-up |
|---|---|---|
| `draft_only` | Creates a Gmail draft in the sender's mailbox; you send it from Gmail. | Becomes a draft in the app for you to review. |
| `scheduled` | Schedules the message to be sent by the app, `send_delay_minutes` from now. | Is drafted and scheduled the same way, without review. |

Either way, each single message can still be sent as a Gmail draft, sent now or scheduled by hand. See [Mailboxes and sending](../outreach/mailboxes-sending.md).

### The settings JSON

`settings` is checked against a fixed schema: these four keys and nothing else (any other key fails with `invalid_campaign_settings`).

| Key | Type | Meaning |
|---|---|---|
| `stage_on_sent` | stage key | When an email of this campaign is sent (by the app, from Gmail, or marked sent by hand), move the lead to this stage. |
| `stage_on_reply` | stage key | When a reply from the lead is matched, move the lead to this stage. |
| `stage_on_deal` | stage key | When a deal is created from the lead, move the lead to this stage. |
| `send_delay_minutes` | integer, 0 or more | With `default_send_mode: "scheduled"`, how many minutes after approval the message is sent. Gives you a window to unschedule. Default 0. |

The three stage keys must be stages of the campaign's pipeline, or the call fails with `unknown_campaign_stage`. They only ever move a lead **forward**: the move happens only when the lead is in an open stage and the target stage comes later in the pipeline. A lead you already moved to Replied stays there when a later email is sent; a disqualified lead (a lost stage) is never pulled back.

## Do it with the API

Create a campaign (returns its id):

```http
POST /rest/v1/rpc/create_campaign
Content-Profile: api_v1
Content-Type: application/json

{
  "p_values": {
    "name": "HU building material webshops 2026 Q4",
    "pipeline_id": "3f6c1d2e-8a41-4b7e-9c55-0d2a6b1e7f10",
    "sender_identity_id": "9a2b7c4d-1e3f-4a5b-8c6d-7e8f9a0b1c2d",
    "settings": { "stage_on_sent": "contacted", "stage_on_reply": "replied", "stage_on_deal": "handed_to_sales" }
  }
}
```

```json
"5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6"
```

Change it. Only the keys you send change; `settings` and `view` are replaced as a whole, so send the complete object. Sending `"scrape_profile_id": null` goes back to the default profile.

```http
POST /rest/v1/rpc/update_campaign
Content-Profile: api_v1
Content-Type: application/json

{
  "p_id": "5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6",
  "p_values": { "default_send_mode": "scheduled", "settings": { "stage_on_sent": "contacted", "send_delay_minutes": 30 } }
}
```

Pause or finish it with `update_campaign` and `{"status": "paused"}` / `{"status": "finished"}`. Archive it:

```http
POST /rest/v1/rpc/archive
Content-Profile: api_v1
Content-Type: application/json

{ "p_entity": "campaign", "p_id": "5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6" }
```

Set its email sequence (see [Templates and sequences](../outreach/templates-sequences.md)):

```http
POST /rest/v1/rpc/save_sequence_steps
Content-Profile: api_v1
Content-Type: application/json

{
  "p_campaign_id": "5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6",
  "p_steps": [
    { "channel": "email", "template_id": "b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e" },
    { "channel": "call", "delay_days": 3 },
    { "channel": "email", "delay_days": 7, "template_id": "c2d3e4f5-a6b7-4c8d-9e0f-1a2b3c4d5e6f" }
  ]
}
```

### The `campaigns` view

```http
GET /rest/v1/campaigns?archived_at=is.null&order=created_at.desc
Accept-Profile: api_v1
```

```json
[
  {
    "id": "5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6",
    "name": "HU building material webshops 2026 Q4",
    "status": "active",
    "pipeline_id": "3f6c1d2e-8a41-4b7e-9c55-0d2a6b1e7f10",
    "sender_identity_id": "9a2b7c4d-1e3f-4a5b-8c6d-7e8f9a0b1c2d",
    "scrape_profile_id": null,
    "default_send_mode": "draft_only",
    "view": {},
    "settings": { "stage_on_sent": "contacted", "stage_on_reply": "replied", "stage_on_deal": "handed_to_sales" },
    "archived_at": null,
    "created_at": "2026-12-01T09:12:44.512Z",
    "updated_at": "2026-12-03T16:40:02.118Z",
    "enrolled_count": 148,
    "crawled_count": 131,
    "contacted_count": 22,
    "replied_count": 4,
    "stage_counts": {
      "new": 9, "strong": 31, "needs_check": 47, "qualified": 6, "contacted": 18, "replied": 3,
      "meeting": 1, "handed_to_sales": 0, "dead": 21, "disqualified": 10, "alternative_services": 2
    }
  }
]
```

| Column | Meaning |
|---|---|
| `enrolled_count` | Leads in the campaign. |
| `crawled_count` | Leads whose company has at least one successful (`done`) crawl. |
| `contacted_count` | Leads with at least one sent email. |
| `replied_count` | Leads with at least one received reply. |
| `stage_counts` | Leads per stage key, every stage of the pipeline listed (0 included). Enough for a funnel: found, crawled, strong, qualified, contacted, replied. |

### Errors you can hit

| Code | Meaning |
|---|---|
| `campaign_name_required` | `create_campaign` without `name`, or with a blank one. (`update_campaign` with a blank `name`, or a `view` that is not an object, fails with a database constraint error instead of a named code.) |
| `pipeline_required`, `sender_identity_required` | The required reference is missing on create. |
| `pipeline_not_found`, `sender_identity_not_found`, `scrape_profile_not_found` | The id is not in this workspace. |
| `pipeline_kind_mismatch` | The pipeline is a sales pipeline; campaigns need an outreach one. |
| `invalid_send_mode` | `default_send_mode` is not `draft_only` or `scheduled`. |
| `invalid_campaign_status` | `status` is not `active`, `paused` or `finished`. |
| `invalid_campaign_settings` | `settings` has an unknown key or a wrong type (e.g. `"send_delay_minutes": "soon"`). |
| `unknown_campaign_stage` | A `stage_on_*` key names a stage that is not in the campaign's pipeline (also after switching to a pipeline that lacks that key). |
| `campaign_not_found` | `update_campaign` with an unknown id. |

The format of errors is explained in [Errors](../api/errors.md).

## Good to know

:::tip
Install a pack first (e.g. [hu-webshop](../packs/hu-webshop.md)): it gives you the outreach pipeline with the triage stages, the sales pipeline and the default scrape profile. Then a campaign is one call plus its rules.
:::

:::warning
`settings` and `view` are replaced, not merged. `update_campaign` with `{"settings": {"send_delay_minutes": 10}}` drops your `stage_on_*` keys. Read the campaign first and send the whole object.
:::

:::warning
Switching a campaign to another pipeline only works while it has no leads and no rules. Leads and rules are bound to the stages of the pipeline they were created in, so the switch fails with a database foreign-key error (`23503`), not a named code. It also fails with `unknown_campaign_stage` when a `stage_on_*` key is missing from the new pipeline. Create a new campaign instead.
:::

:::note
There is no delete for campaigns: finish or archive them. Their leads, messages and timeline stay readable.
:::

## Related

- [Pipelines and stages](pipelines-stages.md)
- [Enrollments (leads)](enrollments.md)
- [Qualification rules and triage](qualification-rules.md)
- [Templates and sequences](../outreach/templates-sequences.md)
- [Mailboxes and sending](../outreach/mailboxes-sending.md)
- [Calling the API](../api/calling-the-api.md)
