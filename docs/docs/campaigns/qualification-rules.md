---
title: "Qualification rules and triage"
sidebar_position: 5
description: "Per-campaign rules that sort leads into stages from crawl, registry and AI data: the condition language, when rules re-run, and the typical triage rule set."
---

# Qualification rules and triage

:::tip TL;DR
Qualification rules are an ordered list of conditions per campaign; the first one that matches a lead puts it into its stage. They re-run whenever crawl, registry or AI data arrives, but only for leads still in the first stage or an automatic stage, so your own decisions are never overwritten.
:::

## When you need this

Right after creating a campaign. Rules are what turns a pile of freshly found companies into a triaged list (Strong / Needs check / Dead in the hu-webshop pack) without anyone clicking. Rules belong to a campaign, so packs do not install them; you (or the integrator) save them per campaign, usually copying the typical set below.

## How it works

A rule is a **condition**, a **stage key** and an optional **outcome reason**. The rules of a campaign are checked in order; the **first match wins** and the lead goes to that rule's stage with that reason. If no rule matches, the lead stays where it is.

### When rules run

```mermaid
flowchart LR
  E[Lead enrolled] --> R[Run the campaign's rules]
  C[Crawl saved<br/>done, empty or failed] --> R
  G[Registry result saved] --> R
  A[AI enricher result saved] --> R
  R --> M{Lead in the first stage<br/>or an automatic stage?}
  M -->|yes| S[First matching rule<br/>moves it]
  M -->|no| N[Left alone]
```

| Event | Rules run? |
|---|---|
| The lead is enrolled | Yes, once, against what is already known about the company. |
| A crawl of the company saves its result, with any status (`done`, `empty`, `failed`) | Yes. After a `done` crawl the `after_crawl` enrichers (registry, AI) are also queued; after `empty` or `failed` they are not. |
| A registry lookup saves its values | Yes. |
| An AI enricher saves its values | Yes. |
| A crawl job dies without saving a result (worker crash, timeout, all retries used) | No. `crawl_status` keeps its previous value; the failure shows in `latest_jobs.crawl`. |
| You edit fields by hand (`set_fields`), pick a contact, or save new rules | No. The lead is re-sorted at the next crawl, registry or AI result. |

Leads enrolled as a bare contact (`p_contact_ids`, no company) are sorted once at enrollment and never again. Their conditions see no company fields and no `crawl_status`. Enroll the company instead.

Each run checks every lead of the company, in every campaign it is in, with that campaign's own rules, but **only leads in the first open stage or in an automatic stage** (`"is_automatic": true`, see [Pipelines and stages](pipelines-stages.md)). A lead you moved to Qualified, Disqualified, Alternative services, Contacted or any other normal stage is never moved by a rule again. A lead in an automatic stage can move to another automatic stage, and back out of an automatic `lost` stage like Dead when a re-crawl succeeds.

Every rule move is recorded on the timeline as `enrollment.stage_changed` with the rule's reason. The move at enrollment is not a separate event: `enrollment.created` already carries the resulting stage.

### What a condition can read

A condition reads one flat object of the lead's data, built from (later sources win on the same key):

1. **Company data**: `name`, `legal_name`, `country`, `tax_no`, `reg_no`, `phone`, `address`, `source`, every company custom field (signals such as `has_webshop_cart`, crawl facts such as `webshop_engine`, registry values such as `revenue`, AI values such as `is_serious`), and the computed **`crawl_status`**.
2. **Contact data** of the lead's recipient: `full_name`, `email`, `phone_e164`, `role` and contact custom fields.
3. **Enrollment fields** of the lead.

Field values are the winning values described in [Fields and facts](../data-model/fields-facts.md), with their real JSON types: booleans are `true`/`false`, numbers are numbers.

`crawl_status` is the status of the company's latest saved crawl:

| Value | Meaning |
|---|---|
| `done` | The site was crawled and pages were saved. |
| `empty` | The crawl finished but found no usable pages. |
| `failed` | The crawl failed, e.g. blocked, or a signal with `fails_run` matched (Mediacenter protection). |
| absent | The company has never been crawled (or has no domain). Test it with `"op": "missing"`. |

`crawl_status` is reserved: no custom field may use that key (`field_key_reserved`).

## Configure it

The typical triage rules for the [hu-webshop pack](../packs/hu-webshop.md):

```json
[
  {
    "condition": {"field": "crawl_status", "op": "in", "value": ["failed", "empty"]},
    "stage_key": "dead",
    "outcome_reason": "no pages / blocked"
  },
  {
    "condition": {"all": [
      {"field": "crawl_status", "op": "eq", "value": "done"},
      {"field": "tax_no", "op": "exists"},
      {"field": "reg_no", "op": "exists"},
      {"any": [
        {"field": "webshop_engine", "op": "exists"},
        {"field": "has_webshop_cart", "op": "eq", "value": true}
      ]}
    ]},
    "stage_key": "strong"
  },
  {
    "condition": {"field": "crawl_status", "op": "eq", "value": "done"},
    "stage_key": "needs_check",
    "outcome_reason": "missing data"
  }
]
```

Read top to bottom:

1. **Dead**: the latest crawl failed or found nothing.
2. **Strong**: crawled, tax and registration numbers known, and a webshop engine was detected or a cart was found.
3. **Needs check**: crawled, but not strong. This is the catch-all for crawled leads.

Where each field comes from:

| Field | Source |
|---|---|
| `crawl_status` | Computed from the latest saved crawl. |
| `tax_no`, `reg_no` | Crawl facts: the scrape profile's `facts` map them from the Hungarian company-info check on the impresszum pages. See [Scrape profiles](../crawling-enrichment/scrape-profiles.md). |
| `webshop_engine` | Crawl fact (`webshop.engine` check). |
| `has_webshop_cart` | A signal: a text check on the crawled pages. See [Signals](../crawling-enrichment/signals.md). |
| `revenue`, `employees`, `ceo_name` | Registry lookup, which runs after a `done` crawl and only when `tax_no` or `reg_no` is already known. See [Registry lookup](../crawling-enrichment/registry-lookup.md). |
| `is_serious`, `has_webshop`, `profile` | The AI lead qualifier, after a `done` crawl. See [AI enrichers](../crawling-enrichment/ai-enrichers.md). |

A lead moves **only when a rule matches**. If no rule matches, it stays where it is. A lead that is not crawled yet matches none of these rules and waits in New. Because the rules re-run, a lead can move more than once as data arrives. For example, if you add a rule above Strong with `{"field": "is_serious", "op": "eq", "value": false}` → `needs_check`, a lead first lands in Strong after the crawl. It then moves to Needs check when the AI qualifier answers `is_serious: false`. A rule on `revenue` (filled by the registry) behaves the same way.

Rule keys:

| Key | Meaning | Default |
|---|---|---|
| `condition` | The condition (below). `{}` or left out matches every lead, which is useful as a last catch-all rule. | `{}` |
| `stage_key` | A stage of the campaign's pipeline. Usually an automatic stage. | required |
| `outcome_reason` | Stored as the lead's `outcome_reason` when the rule moves it. | `null` |

The position is the order in the array.

### The condition language

A condition is either a single test or a group:

```json
{"field": "revenue", "op": "gte", "value": 100000000}
```

```json
{"all": [ {"field": "is_serious", "op": "eq", "value": true}, {"not": {"field": "profile", "op": "contains", "value": "rental"}} ]}
```

| Form | Matches when |
|---|---|
| `{"all": [c1, c2, ...]}` | every condition matches (an empty list matches) |
| `{"any": [c1, c2, ...]}` | at least one matches (an empty list never matches) |
| `{"not": c}` | `c` does not match |
| `{"field": "...", "op": "...", "value": ...}` | the test below is true |

Groups nest freely. Use one of `all`, `any`, `not` per object; if an object has both `all` and `any`, only `all` is used.

| `op` | `value` | True when |
|---|---|---|
| `exists` | none | the field has a non-null value |
| `missing` | none | the field is absent or null |
| `eq` | any JSON | the field equals the value exactly, type included (`true` is not `"true"`, `5` is not `"5"`) |
| `neq` | any JSON | the field is not equal to the value; **also true when the field is missing** |
| `in` | array | the field equals one of the array items |
| `contains` | any JSON | the field is an array (or object) containing the value, or a text containing the value as a substring, case-insensitive (`"profile" contains "webshop"`) |
| `gt`, `gte`, `lt`, `lte` | number or text | the field and the value have the same JSON type and compare greater / greater-or-equal / less / less-or-equal; numbers numerically, texts alphabetically |

A test on a missing field is false for every operator except `missing` and `neq`. One edge case: `in` is also true for a missing field when the value array contains `null`. `exists` is true for any non-null value, an empty text `""` included.

The same condition language is used for enricher conditions (see [Enrichers](../crawling-enrichment/enrichers.md)) and filter segments.

## Do it with the API

Save a campaign's rules. The array replaces all existing rules of the campaign:

```http
POST /rest/v1/rpc/save_qualification_rules
Content-Profile: api_v1
Content-Type: application/json

{
  "p_campaign_id": "5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6",
  "p_rules": [
    {"condition": {"field": "crawl_status", "op": "in", "value": ["failed", "empty"]}, "stage_key": "dead", "outcome_reason": "no pages / blocked"},
    {"condition": {"all": [
      {"field": "crawl_status", "op": "eq", "value": "done"},
      {"field": "tax_no", "op": "exists"},
      {"field": "reg_no", "op": "exists"},
      {"any": [{"field": "webshop_engine", "op": "exists"}, {"field": "has_webshop_cart", "op": "eq", "value": true}]}
    ]}, "stage_key": "strong"},
    {"condition": {"field": "crawl_status", "op": "eq", "value": "done"}, "stage_key": "needs_check", "outcome_reason": "missing data"}
  ]
}
```

Send `"p_rules": []` to remove all rules.

Read them back:

```http
GET /rest/v1/qualification_rules?campaign_id=eq.5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6&order=position
Accept-Profile: api_v1
```

The view has `id`, `campaign_id`, `position`, `condition`, `stage_id`, `outcome_reason` and timestamps (the stage as `stage_id`; join with `stages` for its key).

Check how triage is going: leads still waiting in the first stage, with their crawl job:

```http
GET /rest/v1/campaign_board?campaign_id=eq.5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6&stage_key=eq.new&select=id,company_name,domain,crawl_status,latest_jobs
Accept-Profile: api_v1
```

### Errors you can hit

| Code | Meaning |
|---|---|
| `invalid_condition` | Unknown `op` (e.g. `like`), `field` not a text, `in` without an array, or `all`/`any` not an array. |
| `stage_not_found` | A `stage_key` that is not in the campaign's pipeline. |
| `campaign_not_found` | Unknown campaign. |
| `values_must_be_array` | `p_rules` is not an array. |

The whole call is all or nothing: with one bad rule, the old rules stay.

## Good to know

:::warning
Saving rules does not re-sort existing leads. They are sorted again at their next crawl, registry or AI result. To re-sort now, queue a crawl for the leads in question (`queue_crawl`).
:::

:::warning
Field names in conditions are not checked. A typo (`webshop_engin`) is not an error; the test is simply never true (or always true with `missing` and `neq`). Copy keys from `field_definitions`.
:::

:::warning
A crawl job that dies before saving a result does not change `crawl_status` and does not re-run the rules, so the lead stays in New. Find these with the board query above: `latest_jobs.crawl.status` is `failed` or `dead`, with the reason in `last_error`. See [Jobs and the worker](../events-automation/jobs-worker.md).
:::

:::tip
Order matters: put the most specific rules first and a broad catch-all (like Needs check for every crawled lead) last. Put Dead first, so a failed or empty crawl always wins over anything else the company data still says.
:::

:::tip
Auto-qualifying is one more rule: put a rule with `"stage_key": "qualified"` above Strong. A lead a rule moves to Qualified (a normal stage) is then yours, like any other qualified lead. Nothing sends email by itself: drafting is still your step.
:::

## Related

- [Pipelines and stages](pipelines-stages.md)
- [Enrollments (leads)](enrollments.md)
- [Signals](../crawling-enrichment/signals.md)
- [Registry lookup](../crawling-enrichment/registry-lookup.md)
- [AI enrichers](../crawling-enrichment/ai-enrichers.md)
- [Fields and facts](../data-model/fields-facts.md)
- [The hu-webshop pack](../packs/hu-webshop.md)
