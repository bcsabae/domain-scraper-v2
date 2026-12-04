---
title: "Deals"
sidebar_position: 6
description: "Hand an interested lead to sales: create a deal from an enrollment or a company, move it through the sales pipeline and close it as won or lost."
---

# Deals

:::tip TL;DR
A deal is a sales opportunity with a company, in a sales pipeline. Create it from a lead (or straight from a company) with `create_deal`, move it with `move_deal`, finish it with `close_deal`, and read the board from `deal_board`.
:::

## When you need this

When a lead replied and wants to talk: outreach is done, now there is a proposal, a value and a decision. Deals are deliberately simple in v1: a board with stages, a value with currency, an expected close date, an owner, and won or lost with a reason.

## How it works

```mermaid
flowchart LR
  L[Lead in a campaign<br/>e.g. Meeting] -->|create_deal| P[Proposal<br/>first open stage]
  L -.->|stage_on_deal| H[Lead moves to<br/>Handed to sales]
  P -->|move_deal| N[Negotiation]
  N -->|close_deal won| W[Won]
  N -->|close_deal lost + reason| X[Lost]
  X -.->|move_deal| N
```

- A deal always belongs to a **company**, optionally to a **contact** of that company and to the **enrollment** it came from.
- It lives in a **sales** pipeline (see [Pipelines and stages](pipelines-stages.md)) and starts in its first open stage.
- If it is created from a lead and the campaign has `stage_on_deal` in its settings, the lead moves forward to that stage (in the hu-webshop pack, `handed_to_sales`, a `won` stage). That ends the lead's email sequence.
- `move_deal` moves between **open** stages only. Won and lost go through `close_deal`, which sets the close date and the reason.
- A closed deal can be reopened with `move_deal` to an open stage; this clears the close date and the reason.
- A company can have several deals (e.g. a first project and a later one).

## Configure it

The `p_values` JSON of `create_deal`:

```json
{
  "name": "Példa Építőanyag: B2B webshop integration",
  "value": 4800000,
  "currency": "HUF",
  "expected_close": "2027-02-28",
  "contact_id": "d4e5f6a7-b8c9-4d0e-9f1a-2b3c4d5e6f70",
  "owner_id": "6f7a8b9c-0d1e-4f2a-8b3c-4d5e6f7a8b9c",
  "pipeline_id": null,
  "fields": {}
}
```

| Key | Meaning | Default |
|---|---|---|
| `name` | Deal name. | the company name |
| `value` | Amount, 0 or more. Needs `currency`. | `null` |
| `currency` | Three capital letters (`HUF`, `EUR`). Required when `value` is set. | `null` |
| `expected_close` | Date (`YYYY-MM-DD`). | `null` |
| `contact_id` | A contact of the deal's company. Pass it: the default is only the contact the enrollment itself was created for, which is `null` for company leads (Maps search, form, `enroll` with companies). Use the `contact_id` from the lead's `campaign_board` row. | the enrollment's own contact (usually none) |
| `owner_id` | The responsible member (a user id in this workspace). Can be changed later with `assign_owner`. | `null` |
| `pipeline_id` | The sales pipeline. Can be left out when the workspace has exactly one sales pipeline. | the only sales pipeline |
| `fields` | Values for custom deal fields (`define_field` with entity `deal`), saved as manual values. | none |

## Do it with the API

### Create a deal from a lead

Both `p_enrollment_id` and `p_company_id` are part of the call; pass `null` for the one you do not use. With an enrollment and `p_company_id: null`, the company is taken from the enrollment. If you pass both and they name different companies, `p_company_id` wins and the call fails with a database foreign-key error. Pass only one.

```http
POST /rest/v1/rpc/create_deal
Content-Profile: api_v1
Content-Type: application/json

{
  "p_enrollment_id": "e1f2a3b4-c5d6-4e7f-8a9b-0c1d2e3f4a5b",
  "p_company_id": null,
  "p_values": { "value": 4800000, "currency": "HUF", "expected_close": "2027-02-28", "contact_id": "d4e5f6a7-b8c9-4d0e-9f1a-2b3c4d5e6f70" }
}
```

```json
"0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"
```

### Create a deal straight from a company

For a deal that did not come from a campaign (a referral, an existing client):

```http
POST /rest/v1/rpc/create_deal
Content-Profile: api_v1
Content-Type: application/json

{
  "p_enrollment_id": null,
  "p_company_id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
  "p_values": { "name": "Support retainer 2027", "pipeline_id": "8e7d6c5b-4a39-4281-9f0e-1d2c3b4a5968" }
}
```

### Move and close

```http
POST /rest/v1/rpc/move_deal
Content-Profile: api_v1
Content-Type: application/json

{ "p_deal_id": "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d", "p_stage_key": "negotiation" }
```

```http
POST /rest/v1/rpc/close_deal
Content-Profile: api_v1
Content-Type: application/json

{ "p_deal_id": "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d", "p_won": false, "p_reason": "chose an off-the-shelf plugin" }
```

`p_won: true` moves the deal to the first `won` stage of its pipeline, `false` to the first `lost` stage; `p_reason` is stored as the deal's `outcome_reason` (optional). Each step is recorded on the timeline: `deal.created`, `deal.stage_changed`, `deal.closed`.

### Read the board

```http
GET /rest/v1/deal_board?pipeline_id=eq.8e7d6c5b-4a39-4281-9f0e-1d2c3b4a5968&order=stage_position,expected_close
Accept-Profile: api_v1
```

```json
[
  {
    "id": "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
    "company_id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
    "company_name": "Példa Építőanyag Kft.",
    "contact_id": "d4e5f6a7-b8c9-4d0e-9f1a-2b3c4d5e6f70",
    "enrollment_id": "e1f2a3b4-c5d6-4e7f-8a9b-0c1d2e3f4a5b",
    "pipeline_id": "8e7d6c5b-4a39-4281-9f0e-1d2c3b4a5968",
    "stage_id": "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a",
    "stage_key": "negotiation",
    "stage_label": "Negotiation",
    "stage_position": 1,
    "stage_kind": "open",
    "name": "Példa Építőanyag Kft.",
    "value": 4800000,
    "currency": "HUF",
    "expected_close": "2027-02-28",
    "closed_at": null,
    "outcome_reason": null,
    "owner_id": null,
    "attributes": {},
    "created_at": "2026-12-03T14:02:11.400Z",
    "updated_at": "2026-12-04T08:45:30.012Z"
  }
]
```

Open deals are `stage_kind=eq.open`; won ones `stage_kind=eq.won`. `attributes` holds the custom deal field values. A company's deals also appear in `company_detail.deals`.

### Errors you can hit

| Code | Meaning |
|---|---|
| `company_required` | Neither an enrollment with a company nor a company was given. |
| `enrollment_not_found`, `company_not_found` | Unknown id. |
| `pipeline_required` | No `pipeline_id`, and the workspace has zero or several sales pipelines. |
| `pipeline_not_found` | Unknown `pipeline_id`. |
| `pipeline_kind_mismatch` | `pipeline_id` is an outreach pipeline. |
| `pipeline_has_no_open_stage` | The sales pipeline has no open stage to start in. |
| `contact_not_in_company` | `contact_id` belongs to another company. |
| `owner_must_be_active_person` | `owner_id` is not an active member of the workspace (or is a worker/integration account). |
| `deal_name_required` | No `name` and the company has no name. |
| `deal_not_found` | Unknown deal in `move_deal` / `close_deal`. |
| `stage_not_found` | `move_deal` with a stage key that is not in the deal's pipeline. |
| `use_close_deal` | `move_deal` to a `won` or `lost` stage. Use `close_deal`. |
| `won_required` | `close_deal` without `p_won`. |
| `no_closing_stage` | The pipeline has no `won` (or `lost`) stage to close into. |

## Good to know

:::tip
Set `stage_on_deal` in the campaign settings (see [Campaigns](campaigns.md)) so creating a deal also moves the lead to Handed to sales and stops its follow-ups.
:::

:::warning
A `value` without a `currency`, a negative `value`, or a currency that is not three capital letters (`huf`, `Ft`) is refused by a database constraint error, not by a named code. Always send both, as `4800000` and `HUF`.
:::

:::note
Deals stay simple in v1: no line items, no probability or forecast, one owner. Use custom deal fields for anything else you need to track.
:::

## Related

- [Pipelines and stages](pipelines-stages.md)
- [Enrollments (leads)](enrollments.md)
- [Campaigns](campaigns.md)
- [Fields and facts](../data-model/fields-facts.md)
- [Events](../events-automation/events.md)
