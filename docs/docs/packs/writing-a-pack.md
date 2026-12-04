---
title: "Writing your own pack"
sidebar_position: 3
description: "Folder layout, the seed file, re-applying by name, tests, what a pack can add without code and what needs a worker release, with a complete example pack for local service businesses."
---

# Writing your own pack

:::tip TL;DR
A pack is a `seed.sql` that calls the public `api_v1` configuration RPCs as the workspace owner, plus a small test. Fields, signals, scrape profiles, enrichers on existing providers and pipelines need no code; a new crawl check or a new provider is worker code and needs a worker release.
:::

## When you need this

- You run campaigns in a niche that has no pack yet and want to set up client workspaces the same way every time.
- You maintain a pack and want to change it safely (re-apply it to existing workspaces, keep it tested).

If you only configure one workspace once, you can skip packs and make the same API calls by hand; see the step table on [the hu-webshop page](./hu-webshop.md).

## How it works

```mermaid
flowchart LR
  A[packs/my-pack/seed.sql] -->|packs/install.sh my-pack ws owner| B[one transaction<br/>as the owner]
  B --> C[api_v1 RPCs]
  C -->|all ok| D[commit]
  C -->|any refusal| E[nothing installed]
  F[packs/test.sh] -->|throwaway workspace,<br/>rolled back| G[tests/checks.sql]
```

### Folder layout

```bash
v2/packs/
  install.sh            # packs/install.sh <pack> <workspace_id> <owner_user_id>
  test.sh               # runs the checks of every pack
  local-services/       # your pack (folder name = pack name)
    README.md           # what it is for, what it needs running, the typical campaign rules
    seed.sql            # the configuration: api_v1 calls as the owner
    tests/
      setup.sql         # creates a throwaway owner and workspace
      checks.sql        # pgTAP checks run after the seed
```

### The seed file

`install.sh` wraps `seed.sql` in `begin; … commit;` and runs it on the local database with two variables, `:'workspace_id'` and `:'owner_id'`. The seed's first lines make every following call act as that owner in that workspace (exactly what an API request with the owner's token and `x-workspace-id` header does); the last lines clear it again:

```sql
\set ON_ERROR_STOP on
select set_config('request.jwt.claims', json_build_object('sub', :'owner_id', 'role', 'authenticated')::text, true);
select set_config('request.headers', json_build_object('x-workspace-id', :'workspace_id')::text, true);

-- … api_v1 calls …

select api_v1.update_workspace_settings('{"packs": {"local-services": 1}}');

select set_config('request.jwt.claims', '', true);
select set_config('request.headers', '', true);
```

Rules for the body:

- **Only `api_v1` calls.** Never insert into tables directly: the RPCs validate everything, and a pack must obey the same rules as any client.
- **Order matters.** Define fields before a scrape profile whose `facts` names them (else `unknown_field`); signals create their own boolean fields.
- **Record the version last** with `update_workspace_settings` (owner only; a member gets `forbidden`). Increase the integer when you change the pack.
- **No templates, no campaigns, no rules, no customer data.** Templates are the owner's own texts; rules belong to a campaign (document the typical set in the README).

### Re-applying: idempotent by name

Every config RPC upserts when no `id` is given, so the same seed can run any number of times:

| RPC | Matches an existing row by | On re-apply |
|---|---|---|
| `define_field(p_entity, p_key, p_label, p_type, p_options)` | entity + key + type | Updates label and options; same id |
| `save_signal({…})` | `name` | Overwrites only the keys the seed sends (e.g. `kind`, `value`, `target`, `fails_run`); `enabled` survives unless sent |
| `save_scrape_profile({…})` | `name` | Replaces `config` as a whole; `is_default` as given |
| `save_enricher({…})` | `name` | Overwrites only the keys sent: `config` as a whole, `trigger`, and `writes`, `condition`, `refresh_after` when present. A key the seed leaves out keeps the workspace's value |
| `save_pipeline({…})` | `name` | Upserts stages by `key`, re-orders them, **deletes stages not in the list** |
| `update_workspace_settings({"packs": {…}})` | pack name | Merges into `settings.packs` |

:::warning
Renaming something in a pack creates a new row and leaves the old one behind (matching is by name). Changing a field's type fails with `field_key_taken` (the key exists with the other type). Removing a stage fails with `stage_in_use` while leads sit in it. Treat names, keys and types as permanent once a pack is installed anywhere.
:::

:::warning
Packs in one workspace share one namespace. Two packs that both save a profile called `default`, a pipeline called `Outreach`, or the same field key with another type collide (silent rewrite, `stage_in_use` or `field_key_taken`). Prefix your row names with the pack name (as the example below does), and keep in mind that only one profile can be the default. Or install one pack per workspace.
:::

### Tests

Every pack folder **must** have `tests/setup.sql` and `tests/checks.sql`: `packs/test.sh` loops over all folders under `packs/` and fails a pack without them.

`packs/test.sh` (or `npm run test:packs`) runs, for every folder under `packs/`, the shared test helpers, then `tests/setup.sql`, `seed.sql` and `tests/checks.sql` in one transaction that is rolled back, so nothing stays in your database. It needs the local stack running. A pack passes when the output has `ok` lines and no `not ok`.

`tests/setup.sql` creates the owner and the workspace and sets the two variables the seed expects:

```sql
select tests.create_user('owner@example.test') as owner_id \gset
select tests.create_workspace('Pack', :'owner_id') as workspace_id \gset
```

`tests/checks.sql` is a pgTAP script: `plan(n)`, the checks, `finish()`. Check what matters for the niche, and always check that the pack can be re-applied:

```sql
select plan(4);
select tests.as_user(:'owner_id');

select is((select count(*)::int from api_v1.signals), 3, 'all signals are installed');
select is(
  (select array_agg(key order by position) from api_v1.stages where is_automatic),
  array['good_fit', 'needs_check', 'dead'],
  'the triage stages are automatic'
);
select is(
  api_v1.define_field('company', 'service_area', 'Service area', 'text'),
  (select id from api_v1.field_definitions where entity = 'company' and key = 'service_area'),
  'pack steps can be re-applied without duplicates'
);
select is((select settings #>> '{packs,local-services}' from api_v1.workspaces), '1', 'the pack version is recorded');

select * from finish();
```

## What a pack can add without code, and what needs a worker release

A pack is configuration only. It can **use** everything the running worker and database already support:

| A pack can add (no code) | With these building blocks |
|---|---|
| Company, contact or enrollment fields | Types `text`, `number`, `boolean`, `date`, `select` (with `choices`), `url` |
| Signals | Kinds `contains`, `contains_any`, `pattern`; target `html` or `text`; `fails_run` |
| Scrape profiles | Any crawl settings, contact exclusions, page classification rules, screenshots, `facts` mappings. `preferred_paths`, `exclude_patterns` and `page_classification.rules[].pattern` are regular expressions; they are not checked on save, so a broken one fails the crawl with `invalid_config` |
| Crawl checks, switched on in a profile | Generic: `contacts`, `page_content`, `social_links` (on by default; a profile can switch one off with `false`). Pack checks already in the worker: `hu.company_info`, `hu.phones`, `webshop.engine` |
| Enrichers | Providers `anthropic_claude` and `openai_compatible_llm` (AI), `serpapi_maps` (Google Maps), `hu_beszamolo` (Hungarian registry); triggers `on_create`, `after_crawl`, `manual` (`schedule` is accepted on save but nothing runs it yet) |
| Pipelines | Outreach and sales pipelines, stage kinds `open`, `won`, `lost`, automatic stages |

It **cannot** add, without changing worker code:

- **A new crawl check** (for example reading a German Impressum's Handelsregister number or detecting a booking engine with logic beyond a text match). Checks are Python code in the worker, grouped by pack under their own namespace (`hu.*`, `webshop.*`).
- **A new provider** (another country's company registry, another data API). Providers are worker code too; each pack registers its providers in one place in the worker.
- New field types, signal kinds, enricher triggers or condition operators (those are core).

Such code ships only with a **new worker release**: the worker image is rebuilt and redeployed. Until then a profile naming the new check fails its crawl jobs with `invalid_config: unknown checks: …`, and an enricher naming the new provider fails its jobs with `provider_not_configured: <provider>`. The database accepts both (it only checks that `checks` is an object of booleans and that a provider name is given), so these mistakes show up only when the job runs. Check the job errors after your first crawl ([jobs and the worker](../events-automation/jobs-worker.md)).

:::tip
Before asking for worker code, try a signal. Many "checks" are really "does this text or pattern appear on any page", which a `contains_any` or `pattern` signal does with no release at all, and it can be [backfilled](../crawling-enrichment/signals.md) over sites already crawled.
:::

### What stays out of core

Core (the migrations, the worker's generic parts, the edge functions) never contains niche words: no country, no language, no industry. That is why the core checks have English-only defaults and the hu-webshop pack supplies Hungarian page names, generic email prefixes and page rules. Anything that only makes sense for one niche goes into a pack: its seed (configuration) or its namespaced worker module (code).

## Configure it: a minimal example pack

A pack for local service businesses (plumbers, electricians, cleaners) found through Maps: it records whether the site takes online bookings, shows reviews and offers emergency service, asks Claude what trade the business is in, and gives an outreach pipeline with triage stages. Everything below uses existing building blocks, so it needs no worker release.

`packs/local-services/seed.sql`:

```sql
\set ON_ERROR_STOP on
select set_config('request.jwt.claims', json_build_object('sub', :'owner_id', 'role', 'authenticated')::text, true);
select set_config('request.headers', json_build_object('x-workspace-id', :'workspace_id')::text, true);

select api_v1.define_field('company', 'trade', 'Trade', 'text');
select api_v1.define_field('company', 'service_area', 'Service area', 'text');
select api_v1.define_field('company', 'is_owner_operated', 'Owner-operated', 'boolean');

select api_v1.save_signal($json${
  "name": "has_online_booking", "field_key": "has_online_booking", "label": "Online booking",
  "kind": "contains_any", "value": ["calendly.com", "booksy.com", "setmore.com", "/book-online"], "target": "html"
}$json$::jsonb);
select api_v1.save_signal($json${
  "name": "has_reviews_widget", "field_key": "has_reviews_widget", "label": "Reviews widget",
  "kind": "contains_any", "value": ["trustpilot.com", "elfsight.com", "widget.reviews.io"], "target": "html"
}$json$::jsonb);
select api_v1.save_signal($json${
  "name": "offers_emergency", "field_key": "offers_emergency", "label": "Emergency service",
  "kind": "pattern", "value": "24/7|24 hours|emergency (call|service|plumber|electrician)", "target": "text"
}$json$::jsonb);

select api_v1.save_scrape_profile($json${
  "name": "local-services default",
  "is_default": true,
  "config": {
    "crawl": {
      "max_depth": 2,
      "max_pages": 12,
      "fetch_strategy": "auto",
      "preferred_paths": ["/about", "/contact", "/services", "/areas", "/reviews"],
      "preferred_budget": 5,
      "screenshots": ["home"]
    },
    "page_classification": {
      "rules": [
        {"pattern": "/(about|about-us|our-story)", "type": "about"},
        {"pattern": "/(contact|get-in-touch)", "type": "contact"},
        {"pattern": "/(services|what-we-do)", "type": "services"}
      ]
    },
    "checks": {"contacts": true, "page_content": true, "social_links": true}
  }
}$json$::jsonb);

select api_v1.save_enricher($json${
  "kind": "ai_prompt",
  "name": "Trade classifier",
  "trigger": "after_crawl",
  "writes": ["trade", "service_area", "is_owner_operated"],
  "config": {
    "provider": "anthropic_claude",
    "model": "claude-opus-5-5",
    "inputs": ["all_urls", "page_content"],
    "system_prompt": "You read a local service business's website. Say which trade it is in (one short phrase), which towns or areas it serves, and whether it looks owner-operated (one person or a small family team). Answer with JSON only; leave out what you cannot tell.",
    "user_template": "urls: [{{all_urls}}] content: [{{page_content}}]",
    "response_schema": {
      "type": "object",
      "properties": {
        "trade": {"type": "string"},
        "service_area": {"type": "string"},
        "is_owner_operated": {"type": "boolean"}
      },
      "required": ["trade"],
      "additionalProperties": false
    }
  }
}$json$::jsonb);

select api_v1.save_pipeline($json${
  "name": "Local services outreach",
  "kind": "outreach",
  "stages": [
    {"key": "new", "label": "New"},
    {"key": "good_fit", "label": "Good fit", "is_automatic": true},
    {"key": "needs_check", "label": "Needs check", "is_automatic": true},
    {"key": "contacted", "label": "Contacted"},
    {"key": "replied", "label": "Replied"},
    {"key": "booked_call", "label": "Booked call", "kind": "won"},
    {"key": "dead", "label": "Dead", "kind": "lost", "is_automatic": true},
    {"key": "not_interested", "label": "Not interested", "kind": "lost"}
  ]
}$json$::jsonb);

select api_v1.update_workspace_settings('{"packs": {"local-services": 1}}');

select set_config('request.jwt.claims', '', true);
select set_config('request.headers', '', true);
```

What each part does:

| Part | Purpose |
|---|---|
| `define_field` ×3 | The AI enricher's output fields. Signal fields are created by the signals |
| `has_online_booking`, `has_reviews_widget` | `contains_any`: true when any of the strings appears in a page's HTML |
| `offers_emergency` | `pattern` (a regular expression, matched case-insensitively) on the visible text (`target: text`), so markup does not get in the way |
| Scrape profile | Small sites: 12 pages, `auto` fetch (plain HTTP, browser when needed), only the generic checks, a homepage screenshot. Its `page_classification.rules` list **replaces** the built-in list (lists are not merged), so imprint, privacy, terms and team pages are no longer classified; copy those rules in if you need them |
| Trade classifier | Claude fills `trade`, `service_area`, `is_owner_operated` after every successful crawl |
| Pipeline | Automatic `good_fit`, `needs_check`, `dead` for triage; your decisions in the manual stages |

The README of the pack then documents the typical campaign rules, for example:

```json
[
  {"condition": {"field": "crawl_status", "op": "in", "value": ["failed", "empty"]}, "stage_key": "dead", "outcome_reason": "no website"},
  {"condition": {"all": [
    {"field": "crawl_status", "op": "eq", "value": "done"},
    {"field": "has_online_booking", "op": "eq", "value": false},
    {"field": "is_owner_operated", "op": "eq", "value": true}
  ]}, "stage_key": "good_fit"},
  {"condition": {"field": "crawl_status", "op": "eq", "value": "done"}, "stage_key": "needs_check", "outcome_reason": "unclear"}
]
```

Leads usually come from a Maps search ([Maps search](../lead-sources/maps-search.md)); its enricher uses the `serpapi_maps` provider and can be added to the seed the same way with `save_enricher` (config on [the Maps enricher page](../crawling-enrichment/maps-enricher.md)).

## Do it with the API

Install and test on the local stack, from the `v2` folder:

```bash
packs/test.sh                                   # runs every pack's checks, changes nothing

# then ONE of these two:
packs/install.sh local-services <workspace_id> <owner_user_id>          # into an existing workspace
scripts/create-workspace.sh owner@example.com "Client Ltd" local-services  # new login + workspace + pack
```

Then confirm through the API that the rows are there and the version is recorded:

```http
GET /rest/v1/workspaces?select=id,name,settings
Accept-Profile: api_v1
```

```http
GET /rest/v1/enrichers?select=name,kind,trigger,enabled,config->>provider
Accept-Profile: api_v1
```

Errors a seed typically hits (the transaction rolls back, nothing is installed):

| Error | Cause |
|---|---|
| `invalid_profile_config` | A scrape-profile key is misspelled or has the wrong type (unknown keys are refused), or `preferred_budget` is not below `max_pages`, or the delay range is reversed |
| `unknown_field` | A profile `facts` key names a field that does not exist yet |
| `invalid_signal`, `invalid_signal_target` | Wrong value for the signal kind (e.g. a string for `contains_any`), or a target other than `html`/`text` |
| `field_key_required` | A new signal without `field_key` |
| `field_key_taken`, `field_key_reserved` | The key exists with another type, or is a built-in or computed field (company: `name`, `legal_name`, `tax_no`, `reg_no`, `phone`, `address`, `crawl_status`; contact: `full_name`, `email`, `phone_e164`) |
| `invalid_field_key`, `invalid_label`, `invalid_field_type`, `invalid_field_options` | `define_field` with a bad key, an empty label, an unknown type, or a `select` without `choices` |
| `enricher_provider_required` | Enricher `config` without a `provider` string. An unknown enricher `kind` or `trigger` is refused with a raw database check-constraint error rather than a named code |
| `invalid_pipeline`, `invalid_stage_key`, `invalid_stage_kind`, `invalid_stage_automatic`, `stage_in_use` | Pipeline without name/kind, bad stage key or kind, non-boolean `is_automatic`, or removing a stage that has leads |
| `invalid_workspace_settings`, `forbidden` | The pack version is not a positive integer, or the installing user is not the owner |

Errors that appear only later, on the jobs (the save succeeded):

| Job error | Cause |
|---|---|
| `invalid_config: …` | Unknown check name, invalid signal (e.g. broken regex), or a broken regex in the profile |
| `provider_not_configured: <provider>` | The worker has no settings for that provider (or the name is wrong) |
| `provider_kind_mismatch: …` | The provider serves another enricher kind (e.g. `hu_beszamolo` on an `ai_prompt` enricher) |
| `invalid_enricher_config: …` | The provider refused the enricher `config` (e.g. a missing required key or an invalid `response_schema`) |

Misspelled *optional* AI config keys (say `max_token` instead of `max_tokens`) are silently ignored, so double-check them.

The meaning of every error code: [errors](../api/errors.md).

## Good to know

:::note
`contains` and `contains_any` are case-sensitive exact text matches; `pattern` is a regular expression matched case-insensitively. Write `contains` values in the exact case the sites use (script URLs are usually lowercase).
:::

:::warning
Packs install only on the local Supabase stack for now: `install.sh` and `test.sh` run SQL through the local database container. For a hosted database there is no install script yet; make the same RPC calls over HTTP as the owner.
:::

:::warning
A wrong check name, provider name or a broken regular expression in a `pattern` signal is not refused when you save it; the crawl or enrich jobs fail later with `invalid_config: …` (for example `unknown checks: …` or `invalid signal …`) or `provider_not_configured: …`. After installing a new pack, crawl one company and look at its job status before enrolling hundreds.
:::

:::tip
Write the pack's README for the person installing it: what it is for, which worker job kinds and API keys it needs (for example `ANTHROPIC_API_KEY` for `anthropic_claude`, `SERPAPI_KEY` for `serpapi_maps`), and the typical campaign rules.
:::

## Related

- [Packs overview](./overview.md)
- [The hu-webshop pack](./hu-webshop.md): a complete real pack
- [Fields and facts](../data-model/fields-facts.md), [Signals](../crawling-enrichment/signals.md), [Scrape profiles](../crawling-enrichment/scrape-profiles.md), [Enrichers](../crawling-enrichment/enrichers.md), [AI enrichers](../crawling-enrichment/ai-enrichers.md)
- [Pipelines and stages](../campaigns/pipelines-stages.md), [Qualification rules](../campaigns/qualification-rules.md)
- [Jobs and the worker](../events-automation/jobs-worker.md)
