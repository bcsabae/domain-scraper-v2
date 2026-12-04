---
title: "Signals"
sidebar_position: 3
description: "Cheap text checks on crawled pages that fill boolean company fields, can mark a site as blocked, and can be backfilled over old crawls."
---

# Signals

:::tip TL;DR
A signal looks for a piece of text or a pattern on a company's crawled pages and writes `true` or `false` into a boolean field (for example `has_fb_pixel`). Save one with `save_signal`; run it over existing crawls with `backfill_signal`.
:::

## When you need this

- To detect technologies and features from the website: tracking pixels, a cart, a cookie banner provider, SEO basics, legal-text generators.
- To mark sites you cannot use: a signal with `fails_run: true` turns a match into a failed crawl (a "blocked site").
- To feed [qualification rules](../campaigns/qualification-rules.md) and the [AI](ai-enrichers.md) with yes/no facts that cost nothing to compute.

## How it works

- Every enabled signal of the workspace runs on every crawl, whatever the scrape profile.
- A signal is checked page by page: it matches when it matches on **any single page** (a pattern never spans two pages).
- The result of each signal is stored on the crawl run (`crawl_runs.signals`, keyed by signal `name`).
- For a `done` crawl, each result is written into the signal's boolean field (keyed by `field_key`) as a fact with source `crawl`. A live `empty` or `failed` crawl writes nothing (a [backfill](#backfill-a-new-signal) is different, see below).
- `save_signal` creates the boolean company field for you when `field_key` does not exist yet (label from `label`, else `name`). One field belongs to at most one signal.

### Blocked sites (`fails_run`)

When a signal with `fails_run: true` matches, the crawl gets status `failed` with error `blocked_by_signal: <signal names>`. Its signals and extracts are still stored on the run, but no field is written and no enricher runs. Rules can still see it: `crawl_status` is `failed`, so a rule like `{"field": "crawl_status", "op": "in", "value": ["failed", "empty"]}` can move the lead to Dead.

The hu-webshop pack uses this for sites behind a protection page that returns the same content for every URL:

```json
{
  "name": "blocked_mediacenter",
  "field_key": "blocked_mediacenter",
  "label": "Blocked: Mediacenter protection",
  "kind": "contains",
  "value": "mc_fantasztikus_wp_admin_cms_vedelem",
  "target": "html",
  "fails_run": true
}
```

## Configure it

A pattern signal from the hu-webshop pack (`v2/packs/hu-webshop/seed.sql`), detecting a webshop cart in Hungarian or English:

```json
{
  "name": "has_webshop_cart",
  "field_key": "has_webshop_cart",
  "label": "Webshop cart",
  "kind": "pattern",
  "value": "href=\"[^\"]*(/kosar|/cart\\b|/checkout|/penztar|shop_cart)|>\\s*kos[aá]rba\\b|\"kos[aá]rba\\b|kos[aá]rba\\s*tesz",
  "target": "html",
  "fails_run": false
}
```

A `contains_any` signal (one match of any listed text is enough):

```json
{
  "name": "has_live_chat",
  "field_key": "has_live_chat",
  "label": "Live chat",
  "kind": "contains_any",
  "value": ["tawk.to", "crisp.chat", "widget.intercom.io", "smartsupp"],
  "target": "html"
}
```

| Key | Meaning | Default |
|---|---|---|
| `id` | Update this signal. Without `id`, a signal with the same `name` is updated, else created | none |
| `name` | Unique name; the key of the result in `crawl_runs.signals` | required |
| `field_key` | The boolean company field to fill; created if missing (lowercase letters, digits, `_`) | required for a new signal |
| `label` | Label of the field when `save_signal` creates it | `name` |
| `kind` | `contains` (exact, case-sensitive text), `contains_any` (any of a list of texts, case-sensitive), `pattern` (regular expression, case-insensitive, Python syntax) | required |
| `value` | A non-empty string, or for `contains_any` a non-empty list of non-empty strings | required |
| `target` | `html` (the raw page source, including scripts and tags) or `text` (the visible text only) | `text` |
| `fails_run` | A match fails the crawl as blocked | `false` |
| `enabled` | Disabled signals do not run | `true` |

More examples from the pack, all `contains` on `html`:

| Name | Value |
|---|---|
| `has_google_tagmanager` | `googletagmanager` |
| `has_fb_pixel` | `fbq('` |
| `has_tiktok_pixel` | `ttq.load(` |
| `has_hotjar` | `hjid:` |
| `has_cookiebot` | `cookiebot` |
| `seo_has_description` | `<meta name="description"` |
| `seo_has_schema` | `type="application/ld+json"` |
| `legal_has_aszfgenerator` | `aszfgenerator.hu` |

## Do it with the API

### Save a signal

```http
POST /rest/v1/rpc/save_signal
Content-Profile: api_v1
Content-Type: application/json

{ "p_values": { "name": "has_live_chat", "field_key": "has_live_chat", "label": "Live chat", "kind": "contains_any", "value": ["tawk.to", "smartsupp"], "target": "html" } }
```

Returns the signal id. Saving again with the same `name` updates it, so a pack can be re-applied. Errors:

| Code | Meaning |
|---|---|
| `invalid_signal` | `value` does not fit `kind` (empty string, a string for `contains_any`, ...) |
| `invalid_signal_target` | `target` is not `html` or `text` |
| `field_key_required` | A new signal without `field_key` |
| `invalid_field_key`, `field_key_reserved` | The key is not a valid field key, or is reserved (core fields, `crawl_status`) |
| `signal_field_must_be_boolean_company_field` | `field_key` names an existing field that is not a boolean company field |
| `signal_not_found` | The `id` does not exist |
| SQLSTATE `23505` (unique violation) | Another signal already fills this `field_key`; one field belongs to one signal |

A regular expression that does not compile is only caught by the worker: the next crawls fail with `invalid_config: invalid signal '<name>': …` and nothing is saved. Test patterns before saving them.

List signals with their fields:

```http
GET /rest/v1/signals?select=id,name,field_key,kind,value,target,fails_run,enabled&order=name
Accept-Profile: api_v1
```

To switch a signal off, save it with `"enabled": false`.

### Backfill a new signal

A new signal only runs on future crawls. To fill its field for companies you already crawled, without crawling them again:

```http
POST /rest/v1/rpc/backfill_signal
Content-Profile: api_v1
Content-Type: application/json

{ "p_signal_id": "8e2c4a6f-1b3d-4e5f-9a7c-0d2b4f6a8c13" }
```

It queues one `backfill` job per website, on that website's latest crawl that has stored pages **whatever its status** (`done`, `empty` or `failed`), and returns the number of jobs. The worker reads the stored pages from Storage and writes the field (source `crawl`), also for `empty` and `failed` runs, unlike a live crawl. Because signals are evaluated page by page, a backfill gives the same answer as a live crawl would have on those pages.

Worker errors you may see on backfill jobs: `signal_not_found` (the signal was disabled or deleted), `crawl_run_not_found` (the crawl run was deleted), `crawl_run_without_raw_file`, `raw_file_not_found`, `raw_file_unreadable`, `raw_file_too_large`, `invalid_signal`.

## Good to know

:::tip
Use `target: "html"` for technology markers (scripts, meta tags, links) and `target: "text"` for wording a visitor reads. `text` ignores everything inside tags, so `fbq('` would never match there.
:::

:::warning
`contains` and `contains_any` are case-sensitive; `pattern` is case-insensitive. `"Cookiebot"` will not find `cookiebot`; use a pattern or the exact spelling of the source.
:::

:::warning
A `fails_run` signal throws away the whole crawl's field updates for that site. Use it only for markers that really mean "this is not the company's real site" (protection pages, parked domains), not for ordinary disqualifiers; those belong in a [qualification rule](../campaigns/qualification-rules.md).
:::

:::note
The backfill worker only handles `backfill` jobs if `backfill` is in its `WORKER_KINDS` (see [jobs and the worker](../events-automation/jobs-worker.md)).
:::

## Related

- [Scrape profiles](scrape-profiles.md)
- [Fields and facts](../data-model/fields-facts.md)
- [Qualification rules](../campaigns/qualification-rules.md)
- [hu-webshop pack](../packs/hu-webshop.md)
