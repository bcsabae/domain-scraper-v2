---
title: "Enrollments (leads)"
sidebar_position: 4
description: "Put companies or contacts into a campaign as leads, move them between stages with a reason, and read the campaign_board and enrollment_detail views."
---

# Enrollments (leads)

:::tip TL;DR
A lead is an enrollment: one company (or contact) in one campaign, at one stage, with an optional outcome reason. Add leads with `enroll`, move them with `move_stage`, and read the triage list and lead details from `campaign_board` and `enrollment_detail`.
:::

## When you need this

- When companies enter a campaign: from a Maps search, the website form, an API import, or by hand with `enroll`.
- Every day in triage and lead review: reading the board, deciding on a lead (Qualify / Disqualify / Alternative services).
- When an integrator builds a UI or an automation on top of the leads.

## How it works

An enrollment links a **company** (normally) or a **contact** to a **campaign**. It has:

| Property | Meaning |
|---|---|
| stage | Where the lead is in the campaign's outreach pipeline. |
| `outcome_reason` | Free text kept with the last stage move ("no webshop", "too small", "no pages / blocked"). Cleared when a move has no reason. |
| contact | The person the emails go to: the enrolled contact, or else the company's primary contact (set when you pick a contact). |
| sequence position | `current_step_id` (last step done) and `next_action_at` (when the next follow-up is due). |
| `owner_id` | Optional responsible member (`assign_owner` with entity `enrollment`). |
| `source` | How the lead came in: `manual` (default of `enroll`), `maps search`, `website form`, or whatever an API caller passes. |
| `attributes` | Values of enrollment fields (campaign-specific custom fields). See [Fields and facts](../data-model/fields-facts.md). |

A company can be in many campaigns, but only **once per campaign**: enrolling it again does nothing and returns no new id.

### What happens when a lead is enrolled

```mermaid
flowchart TB
  E[enroll] --> F[Lead created in the first open stage]
  F --> R{A qualification rule matches?}
  R -->|yes| S[Lead placed in the rule's stage<br/>with its outcome_reason]
  R -->|no| K[Stays in the first stage]
  S --> C{Company ever crawled?}
  K --> C
  C -->|no| Q[Crawl queued with the campaign's scrape profile]
  C -->|yes| T[No new crawl]
  Q --> A[enrollment.created on the timeline]
  T --> A
```

1. The lead starts in the first open stage of the campaign's pipeline.
2. The campaign's [qualification rules](qualification-rules.md) are checked once against what is already known about the company, so a known company can land straight in Strong or Dead.
3. If the company's website was never crawled, a crawl is queued with the campaign's scrape profile (or the workspace default). A company crawled earlier, for any campaign, is not crawled again automatically; use `queue_crawl` for a fresh crawl.
4. An `enrollment.created` event is recorded with the stage the lead ended up in.

When the crawl, registry lookup and AI qualifier finish, the rules run again and keep re-sorting the lead while it is in the first stage or an automatic stage. See [Qualification rules and triage](qualification-rules.md).

### Already known and already contacted companies

Companies are never duplicated: Maps search, the website form and `upsert_company` find an existing company by its domain, tax number or registration number and reuse it. To show "already known" or "already contacted in another campaign" next to a lead, read the company's other enrollments and messages:

- `company_detail.enrollments` lists every campaign the company is in, with stage and outcome reason.
- `inbox?company_id=eq.<id>&status=eq.sent` lists emails already sent to it, in any campaign.

There is no ready-made "already contacted" flag on the board; a UI derives it from these two reads.

### Do-not-contact

Suppressions do not stop a company from being enrolled or triaged, but they block every email to it: drafting fails with `recipient_suppressed`, a queued send fails, and a due follow-up becomes a to-do task with that reason instead of a message. A domain suppression covers the company's own domain, so even a free-mail contact of that company is blocked. See [Do-not-contact list](../data-model/do-not-contact.md).

## Do it with the API

### Enroll companies or contacts

```http
POST /rest/v1/rpc/enroll
Content-Profile: api_v1
Content-Type: application/json

{
  "p_campaign_id": "5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6",
  "p_company_ids": ["a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d", "b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e"],
  "p_source": "manual"
}
```

```json
["e1f2a3b4-c5d6-4e7f-8a9b-0c1d2e3f4a5b", "f2a3b4c5-d6e7-4f8a-9b0c-1d2e3f4a5b6c"]
```

| Argument | Meaning | Default |
|---|---|---|
| `p_campaign_id` | The campaign. | required |
| `p_company_ids` | Companies to enroll. | `null` |
| `p_contact_ids` | Contacts to enroll on their own. Such a lead has no company: it is sorted by the rules once at enrollment, never re-sorted by crawl, registry or AI results, and its rules see no company fields or `crawl_status`. Prefer enrolling the contact's company. | `null` |
| `p_source` | Free text stored as the lead's `source`. | `manual` |

It returns the ids of the **new** enrollments only; companies already in the campaign are skipped silently.

To enroll a saved list of companies, read it with `segment_companies` and pass the ids to `enroll`:

```http
POST /rest/v1/rpc/segment_companies
Content-Profile: api_v1
Content-Type: application/json

{ "p_segment_id": "c3d4e5f6-a7b8-4c9d-8e0f-2a3b4c5d6e7f" }
```

Segments are company lists, static (`add_to_segment`) or filter-based (`save_segment` with a `filter` in the same condition language as [qualification rules](qualification-rules.md)). They do not belong to a campaign.

### Move a lead

```http
POST /rest/v1/rpc/move_stage
Content-Profile: api_v1
Content-Type: application/json

{
  "p_enrollment_id": "e1f2a3b4-c5d6-4e7f-8a9b-0c1d2e3f4a5b",
  "p_stage_key": "disqualified",
  "p_reason": "micro operator, no B2B"
}
```

The reason becomes the lead's `outcome_reason` (leave it out to clear it). The move is recorded as `enrollment.stage_changed` with `from_stage_key`, `to_stage_key` and `reason`. Moving a lead to a stage it is already in, with the same reason, does nothing. Moving to a `won` or `lost` stage clears the pending follow-up, so the sequence stops.

The three lead-review decisions are just moves: `qualified`, `disqualified` (with a reason) and `alternative_services` (with what they need instead).

### Read the board

```http
GET /rest/v1/campaign_board?campaign_id=eq.5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6&stage_is_automatic=eq.true&order=stage_position,company_name
Accept-Profile: api_v1
```

```json
[
  {
    "id": "e1f2a3b4-c5d6-4e7f-8a9b-0c1d2e3f4a5b",
    "campaign_id": "5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6",
    "company_id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
    "company_name": "Példa Építőanyag Kft.",
    "domain": "pelda-epitoanyag.hu",
    "contact_id": null,
    "contact_name": null,
    "contact_email": null,
    "stage_id": "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
    "stage_key": "strong",
    "stage_label": "Strong",
    "stage_position": 1,
    "stage_kind": "open",
    "stage_is_automatic": true,
    "outcome_reason": null,
    "current_step_id": null,
    "next_action_at": null,
    "owner_id": null,
    "source": "maps search",
    "attributes": {},
    "company_attributes": {
      "brand_name": "Példa", "webshop_engine": "shoprenter", "has_webshop_cart": true,
      "is_serious": true, "profile": "building material webshop", "revenue": 412000000
    },
    "created_at": "2026-12-02T10:14:03.221Z",
    "updated_at": "2026-12-02T10:31:47.905Z",
    "crawl_status": "done",
    "crawl_error": null,
    "crawl_finished_at": "2026-12-02T10:20:11.004Z",
    "latest_jobs": {
      "crawl": {"status": "done", "last_error": null, "updated_at": "2026-12-02T10:20:11.310Z"}
    },
    "latest_enrichments": {
      "7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d": {"name": "Hungarian company registry (beszamolo)", "kind": "registry", "status": "done", "last_error": null, "updated_at": "2026-12-02T10:22:40.118Z"},
      "8b9c0d1e-2f3a-4b4c-9d5e-6f7a8b9c0d1e": {"name": "Lead qualifier", "kind": "ai_prompt", "status": "failed", "last_error": "llm_timeout", "updated_at": "2026-12-02T10:31:47.700Z"}
    }
  }
]
```

| Column | Meaning |
|---|---|
| `id` | The enrollment id (use it for `move_stage`, `draft_message`, `create_deal`). |
| `company_id`, `company_name`, `domain` | The company and its primary domain. |
| `contact_id`, `contact_name`, `contact_email` | The recipient: the enrolled contact, else the company's primary contact; `null` until you pick one. |
| `stage_id`, `stage_key`, `stage_label`, `stage_position`, `stage_kind` | The current stage. Sort by `stage_position` for a board. |
| `stage_is_automatic` | `true` while the lead is in an automatic stage, i.e. rules may still move it. Filter on it for the triage list. |
| `outcome_reason` | Reason of the last move (by you or by a rule). |
| `current_step_id`, `next_action_at` | Sequence progress: last step done and when the next one is due. |
| `owner_id`, `source`, `attributes` | Owner, how the lead came in, enrollment field values. |
| `company_attributes` | The company's custom field values (signals, registry and AI results, your corrections). |
| `crawl_status` | Status of the company's latest saved crawl: `done`, `empty`, `failed`, or `null` if no crawl was ever saved. A crawl that is queued or running does not count until it saves its result; watch `latest_jobs.crawl` for that. |
| `crawl_error`, `crawl_finished_at` | The latest crawl's error (e.g. `blocked_by_signal: Blocked: Mediacenter protection`) and finish time. |
| `latest_jobs` | Newest job per job kind for the company (`crawl`, `send`, ...), each with `status`, `last_error`, `updated_at`. Enricher jobs are not here. |
| `latest_enrichments` | Newest job per enricher, keyed by enricher id, with `name`, `kind`, `status`, `last_error`, `updated_at`. Two AI enrichers each show their own status, so one failure cannot hide behind the other. |

Job statuses are `queued`, `running`, `done`, `failed`, `cancelled` and `dead`. See [Jobs and the worker](../events-automation/jobs-worker.md).

### Read one lead

```http
GET /rest/v1/enrollment_detail?id=eq.e1f2a3b4-c5d6-4e7f-8a9b-0c1d2e3f4a5b
Accept-Profile: api_v1
```

`enrollment_detail` has the lead's board columns plus three lists:

| Column | Content |
|---|---|
| `messages` | Every email in and out: `id`, `direction`, `status`, `delivery`, `subject`, `to_email`, `scheduled_at`, `sent_at`, `created_at`. |
| `tasks` | Call and to-do tasks of this lead: `id`, `kind`, `due_at`, `done_at`, `notes`. |
| `timeline` | The lead's activities, newest first: `id`, `type`, `payload`, `actor_kind`, `created_at`. |

For the full company picture (all fields with sources, contacts, all campaigns, deals, latest crawl with screenshots) read `company_detail` with the `company_id`. See [Companies and contacts](../data-model/companies-contacts.md).

:::warning
`enrollment_detail` does not include the triage columns (`stage_is_automatic`, `crawl_status`, `crawl_error`, `crawl_finished_at`, `latest_jobs`, `latest_enrichments`). Read those from `campaign_board?id=eq.<id>`, or the latest crawl from `company_detail.latest_crawl`.
:::

### Errors you can hit

| Code | Meaning |
|---|---|
| `campaign_not_found` | Unknown campaign id. |
| `campaign_closed` | The campaign is `finished` or archived. |
| `pipeline_has_no_open_stage` | The campaign's pipeline has no `open` stage to start in. |
| `company_not_found`, `contact_not_found` | An id in the lists is unknown (nothing is enrolled then: the call is all or nothing). |
| `enrollment_not_found` | `move_stage` with an unknown enrollment. |
| `stage_not_found` | The stage key is not in the lead's pipeline. |
| `forbidden` | The caller's role may not do this (e.g. a worker account moving stages). |

## Good to know

:::tip
The triage list is the leads in an automatic stage plus those still waiting in the first stage:

```http
GET /rest/v1/campaign_board?campaign_id=eq.5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6&or=(stage_is_automatic.is.true,stage_key.eq.new)&order=stage_position,company_name
Accept-Profile: api_v1
```

The lead-review queue is usually only Strong and Needs check (`stage_key=in.(strong,needs_check)`), one lead at a time. Dead leads need no decision. Glance at them for wrongly blocked sites (`crawl_error`) and re-crawl those.
:::

:::warning
Moving a lead by hand into an automatic stage (e.g. back to Needs check) hands it back to the rules: the next crawl or enrichment result may move it again.
:::

:::note
Enrolling a company does not crawl it again if it was ever crawled before. If its data is old, queue a crawl with `queue_crawl`; the rules re-run when it finishes.
:::

## Related

- [Qualification rules and triage](qualification-rules.md)
- [Pipelines and stages](pipelines-stages.md)
- [Lead sources](../lead-sources/overview.md)
- [Do-not-contact list](../data-model/do-not-contact.md)
- [Timeline](../events-automation/timeline.md)
- [Templates and sequences](../outreach/templates-sequences.md)
