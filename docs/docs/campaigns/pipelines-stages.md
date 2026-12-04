---
title: "Pipelines and stages"
sidebar_position: 3
description: "Define the outreach and sales pipelines with save_pipeline: stage keys, order, open/won/lost kinds, automatic triage stages and outcome stages."
---

# Pipelines and stages

:::tip TL;DR
A pipeline is an ordered list of stages; outreach pipelines hold leads, sales pipelines hold deals. You define one with a single `save_pipeline` JSON, and mark the stages rules may keep re-sorting with `"is_automatic": true`.
:::

## When you need this

Once per workspace, before the first campaign: an integrator installs a pack (which brings both pipelines) or calls `save_pipeline` directly. Later you edit a pipeline when you add a stage, rename one or change the order. Several campaigns can share one outreach pipeline.

## How it works

There are two kinds of pipeline, fixed at creation:

| Kind | Holds | Used by |
|---|---|---|
| `outreach` | Enrollments (leads) | Campaigns. A campaign must point at an outreach pipeline. |
| `sales` | Deals | `create_deal`. Usually one per workspace. |

Every stage has a **key** (stable id used by the API, rules and settings), a **label** (what people see), a **position** (its order) and a **kind**:

| Stage kind | Meaning |
|---|---|
| `open` | Work in progress. The **first open stage** (lowest position) is where new leads and new deals start. |
| `won` | A successful end. For deals, `close_deal(won = true)` uses the first `won` stage. |
| `lost` | An unsuccessful end. For deals, `close_deal(won = false)` uses the first `lost` stage. |

Kinds matter for automation: follow-up emails run only while a lead is in an `open` stage, and the campaign's `stage_on_sent` / `stage_on_reply` / `stage_on_deal` never move a lead out of a `won` or `lost` stage.

### Automatic stages and outcome stages

An outreach pipeline has two sorts of stages besides the start:

```mermaid
flowchart LR
  N[New<br/>first stage] -->|rules| S[Strong<br/>automatic]
  N -->|rules| C[Needs check<br/>automatic]
  N -->|rules| D[Dead<br/>automatic, lost]
  S <-->|rules| C
  C <-->|rules| D
  S -->|you| Q[Qualified]
  C -->|you| X[Disqualified<br/>lost]
  C -->|you| A[Alternative services<br/>lost]
  Q --> K[Contacted] --> R[Replied] --> M[Meeting] --> H[Handed to sales<br/>won]
```

- **Automatic stages** (`"is_automatic": true`) are owned by the [qualification rules](qualification-rules.md). While a lead is in the first stage or in an automatic stage, the rules re-check it every time new crawl, registry or AI data arrives and may move it again, also from one automatic stage to another, and also out of an automatic `lost` stage such as Dead (a site that failed once can be crawled again and come back).
- **Outcome stages** are your decisions in lead review: in the hu-webshop pack, **Qualified** (open), **Disqualified** and **Alternative services** (both lost). They are ordinary, non-automatic stages: once you move a lead there, no rule ever moves it again. The reason you give with the move is kept as the lead's `outcome_reason` (e.g. "too small", "no webshop", "wants SEO, not software").

Any stage that is neither first nor automatic is "yours": Qualified, Contacted, Replied, Meeting and so on.

## Configure it

The outreach and sales pipelines of the [hu-webshop pack](../packs/hu-webshop.md):

```json
{
  "name": "Outreach",
  "kind": "outreach",
  "stages": [
    {"key": "new", "label": "New"},
    {"key": "strong", "label": "Strong", "is_automatic": true},
    {"key": "needs_check", "label": "Needs check", "is_automatic": true},
    {"key": "qualified", "label": "Qualified"},
    {"key": "contacted", "label": "Contacted"},
    {"key": "replied", "label": "Replied"},
    {"key": "meeting", "label": "Meeting"},
    {"key": "handed_to_sales", "label": "Handed to sales", "kind": "won"},
    {"key": "dead", "label": "Dead", "kind": "lost", "is_automatic": true},
    {"key": "disqualified", "label": "Disqualified", "kind": "lost"},
    {"key": "alternative_services", "label": "Alternative services", "kind": "lost"}
  ]
}
```

```json
{
  "name": "Sales",
  "kind": "sales",
  "stages": [
    {"key": "proposal", "label": "Proposal"},
    {"key": "negotiation", "label": "Negotiation"},
    {"key": "won", "label": "Won", "kind": "won"},
    {"key": "lost", "label": "Lost", "kind": "lost"}
  ]
}
```

Pipeline keys:

| Key | Meaning | Default |
|---|---|---|
| `id` | Update this pipeline. Without it, the pipeline is matched by `name`; if none has that name, a new one is created. | none |
| `name` | Unique name in the workspace. Required for a new pipeline. | none |
| `kind` | `outreach` or `sales`. Required for a new pipeline; cannot be changed later. | none |
| `stages` | The complete ordered list of stages. Leave it out to change only the name. | none |

Stage keys:

| Key | Meaning | Default |
|---|---|---|
| `key` | Stable identifier: lowercase letters, digits and `_`, starting with a letter, at most 63 characters (`needs_check`, `handed_to_sales`). | required |
| `label` | Display name. | the key |
| `kind` | `open`, `won` or `lost`. | `open` |
| `is_automatic` | `true` if qualification rules may keep re-sorting leads in this stage. `null` counts as `false`. | `false` |

There is no `position` key: the **order of the array is the position** (0, 1, 2, ...). The first `open` stage in that order is the start stage, so put `new` first.

## Do it with the API

Create or update a pipeline (returns its id; installing the same JSON twice updates the same pipeline by name):

```http
POST /rest/v1/rpc/save_pipeline
Content-Profile: api_v1
Content-Type: application/json

{
  "p_values": {
    "name": "Sales",
    "kind": "sales",
    "stages": [
      {"key": "proposal", "label": "Proposal"},
      {"key": "negotiation", "label": "Negotiation"},
      {"key": "won", "label": "Won", "kind": "won"},
      {"key": "lost", "label": "Lost", "kind": "lost"}
    ]
  }
}
```

```json
"8e7d6c5b-4a39-4281-9f0e-1d2c3b4a5968"
```

Saving `stages` replaces the list: stages with a known key are updated (label, kind, position, `is_automatic`), new keys are added, and keys you left out are deleted. Leads, deals and rules keep pointing at the same stage as long as its key stays.

Read pipelines and their stages:

```http
GET /rest/v1/pipelines?kind=eq.outreach
Accept-Profile: api_v1
```

```http
GET /rest/v1/stages?pipeline_id=eq.3f6c1d2e-8a41-4b7e-9c55-0d2a6b1e7f10&order=position
Accept-Profile: api_v1
```

```json
[
  {"id": "0b1c…", "pipeline_id": "3f6c1d2e-8a41-4b7e-9c55-0d2a6b1e7f10", "key": "new", "label": "New", "position": 0, "kind": "open", "is_automatic": false, "created_at": "2026-12-01T09:00:00Z", "updated_at": "2026-12-01T09:00:00Z"},
  {"id": "1c2d…", "pipeline_id": "3f6c1d2e-8a41-4b7e-9c55-0d2a6b1e7f10", "key": "strong", "label": "Strong", "position": 1, "kind": "open", "is_automatic": true, "created_at": "2026-12-01T09:00:00Z", "updated_at": "2026-12-01T09:00:00Z"}
]
```

`pipelines` has `id`, `name`, `kind`, `created_at`, `updated_at`. `stages` has `id`, `pipeline_id`, `key`, `label`, `position`, `kind`, `is_automatic` and timestamps.

### Errors you can hit

| Code | Meaning |
|---|---|
| `invalid_pipeline` | A new pipeline without `name` or with a `kind` other than `outreach` / `sales`. |
| `invalid_stage_key` | A stage key that does not match the key format (e.g. `Needs-Check`). |
| `invalid_stage_kind` | A stage kind other than `open`, `won`, `lost`. |
| `invalid_stage_automatic` | `is_automatic` is not a boolean (e.g. `"yes"`). |
| `stage_in_use` | You left out a stage that still has leads, deals or rules. Move them first, or keep the stage. |
| `pipeline_not_found` | The `id` is not in this workspace. |
| `pipeline_kind_immutable` | You tried to change the `kind` of an existing pipeline. |
| `values_must_be_object` / `values_must_be_array` | `p_values` is not an object or `stages` is not an array. |

## Good to know

:::warning
`is_automatic` is part of every save. Re-saving a pipeline without the flag on a stage turns it back into a normal stage, and the rules stop re-sorting the leads there. Always send the full stage list as you want it.
:::

:::warning
Do not mark your decision stages (Qualified, Disqualified, Alternative services) as automatic: a lead you disqualified by hand would be moved again as soon as new data arrives.
:::

:::warning
Removing or re-keying a stage that a campaign's `stage_on_sent`, `stage_on_reply` or `stage_on_deal` points to succeeds without an error. The automatic move simply stops happening. Check the `settings` of the campaigns that use the pipeline, and update them with `update_campaign`.
:::

:::tip
Renaming a stage is safe: change the `label`, keep the `key`. Rules, campaign settings and API clients use the key.
:::

:::note
A pipeline needs at least one `open` stage to take leads or deals (`pipeline_has_no_open_stage` otherwise). A sales pipeline needs a `won` and a `lost` stage for `close_deal` to work (`no_closing_stage`).
:::

## Related

- [Qualification rules and triage](qualification-rules.md)
- [Enrollments (leads)](enrollments.md)
- [Deals](deals.md)
- [Campaigns](campaigns.md)
- [The hu-webshop pack](../packs/hu-webshop.md)
