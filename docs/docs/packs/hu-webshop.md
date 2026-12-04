---
title: "The hu-webshop pack"
sidebar_position: 2
description: "Everything the hu-webshop pack installs (fields, 17 signals, scrape profile, registry and AI enrichers, pipelines), what it needs running, and how to install it."
---

# The hu-webshop pack

:::tip TL;DR
`hu-webshop` configures a workspace for qualifying Hungarian webshops and building-material companies: it crawls their sites, reads tax and registration numbers, looks them up in the company registry, asks Claude whether they fit, and gives you an outreach pipeline whose automatic stages sort the leads. Install it with `scripts/create-workspace.sh … hu-webshop` and add a campaign with triage rules.
:::

## When you need this

- You prospect Hungarian e-commerce, wholesale or building-material companies and want the configuration the agency already uses in production.
- You are writing a pack for another niche and want a complete, tested example to copy from. The configuration JSON on this page is the real content of `v2/packs/hu-webshop/seed.sql`; the triage rules come from the pack's README, and the example AI answer is an illustration.

## How it works

```mermaid
flowchart TD
  A[Company with a website] --> B[Crawl with the default profile]
  B -->|17 signals| C[Boolean fields: pixels, SEO, legal, cart, ...]
  B -->|facts| D[tax_no, reg_no, legal_name, webshop_engine]
  B -->|crawl failed or empty| X[Rules: Dead]
  D -->|reg_no or tax_no exists| E[Registry lookup: beszamolo]
  B --> F[AI qualifier: Claude]
  E --> G[legal_name, ceo_name, revenue, profit, employees, financial_year]
  F --> H[is_serious, has_webshop, profile]
  G --> R[Qualification rules re-sort the lead]
  H --> R
  R --> S1[Strong]
  R --> S2[Needs check]
```

1. A company with a website is crawled with the pack's default scrape profile (Playwright, up to 30 pages, Hungarian page names preferred, homepage and a product page screenshotted).
2. The crawl evaluates the 17 signals and fills one boolean field per signal; the pack's checks extract the tax number, registration number, company name and webshop engine into fields. One signal (`blocked_mediacenter`) marks the site as failed.
3. Only after a successful (`done`) crawl, the two `after_crawl` enrichers are queued: the registry lookup (only if a tax or registration number was found) and the AI qualifier.
4. Every time new data arrives, the campaign's qualification rules re-sort leads that are still in **New** or in an automatic stage (Strong, Needs check, Dead). A failed or empty crawl re-sorts too, so a dead site ends up in **Dead**.
5. You review Strong and Needs check leads and move them on by hand (Qualified, Disqualified, Alternative services). From then on no rule moves them.

## What it installs

| Part | Count | Scope |
|---|---|---|
| Company fields | 10 own fields + 2 qualifier booleans + 17 signal booleans (created by the signals) | Workspace |
| Signals | 17, all on raw HTML | Workspace |
| Scrape profile | 1, `default`, marked as the default | Workspace |
| Enrichers | 2: registry (`hu_beszamolo`) and AI (`anthropic_claude`) | Workspace |
| Pipelines | `Outreach` (11 stages, 3 automatic) and `Sales` (4 stages) | Picked by campaigns |
| Workspace setting | `{"packs": {"hu-webshop": 1}}` | Workspace |

**Not included:** email templates and sequences (your own texts, see [templates and sequences](../outreach/templates-sequences.md)), mailboxes and sender identities, campaigns, qualification rules (they belong to a campaign; the typical set is [below](#triage-rules-for-a-campaign)) and a Maps search enricher.

## Fields

The pack uses three built-in company fields (`legal_name`, `tax_no`, `reg_no`) and defines these:

| Key | Label | Type | Filled by |
|---|---|---|---|
| `brand_name` | Brand name | text | You (manually or by API); handy in templates |
| `greeting_name` | Greeting name | text | You; handy in templates |
| `ceo_name` | CEO | text | Registry |
| `has_webshop` | Has webshop | boolean | AI qualifier |
| `is_serious` | Serious operation | boolean | AI qualifier |
| `profile` | Sector profile | text | AI qualifier |
| `webshop_engine` | Webshop engine | text | Crawl (`webshop.engine` check: `shopify`, `shoprenter`, `wordpress` or `unas`; `wordpress` means any site with `/wp-content`, shop or not) |
| `product_url` | Product page | url | You (nothing in the pack fills it) |
| `revenue` | Revenue (HUF) | number | Registry |
| `profit` | Profit (HUF) | number | Registry |
| `employees` | Employees | number | Registry |
| `financial_year` | Financial year | number | Registry |
| `legal_name` (built-in) | | text | Crawl, then registry (the registry value wins) |
| `tax_no`, `reg_no` (built-in) | | text | Crawl |

Each field is one call:

```http
POST /rest/v1/rpc/define_field
Content-Profile: api_v1
Content-Type: application/json

{ "p_entity": "company", "p_key": "revenue", "p_label": "Revenue (HUF)", "p_type": "number" }
```

When two sources fill the same field, the usual priority applies (manual > derived > registry > AI > crawl = form; between crawl and form the newer value wins), see [fields and facts](../data-model/fields-facts.md).

## The 17 signals

Every signal looks at the raw HTML (`"target": "html"`) of each crawled page and fills a boolean company field with the same key as the signal. This is one of them, exactly as the pack saves it:

```json
{
  "name": "has_fb_pixel",
  "field_key": "has_fb_pixel",
  "label": "Facebook pixel",
  "kind": "contains",
  "value": "fbq('",
  "target": "html",
  "fails_run": false
}
```

| Name (= field key) | Label | Kind | Value |
|---|---|---|---|
| `has_google_tagmanager` | Google Tag Manager | contains | `googletagmanager` |
| `has_fb_pixel` | Facebook pixel | contains | `fbq('` |
| `has_tiktok_pixel` | TikTok pixel | contains | `ttq.load(` |
| `has_hotjar` | Hotjar | contains | `hjid:` |
| `has_hubspot` | HubSpot | contains | `hs-script-loader` |
| `has_clarity` | Microsoft Clarity | contains | `clarity('set'` |
| `has_cookiebot` | Cookiebot | contains | `cookiebot` |
| `seo_has_title` | SEO: title | contains | `<title>` |
| `seo_has_description` | SEO: description | contains | `<meta name="description"` |
| `seo_has_canonical` | SEO: canonical | contains | `<link rel="canonical"` |
| `seo_has_og` | SEO: Open Graph | contains | `<meta property="og:` |
| `seo_has_schema` | SEO: structured data | contains | `type="application/ld+json"` |
| `legal_has_fogyasztobarat` | Legal: Fogyasztóbarát | contains | `fogyasztobarat.hu` |
| `legal_has_aszfgenerator` | Legal: ÁSZF generátor | contains | `aszfgenerator.hu` |
| `legal_has_virtualjog` | Legal: Virtualjog | contains | `api.virtualjog.hu` |
| `blocked_mediacenter` | Blocked: Mediacenter protection | contains | `mc_fantasztikus_wp_admin_cms_vedelem` (**`fails_run: true`**) |
| `has_webshop_cart` | Webshop cart | pattern | see below |

`blocked_mediacenter` is the only signal with `fails_run: true`: when a page contains the hosting provider's bot-protection marker, the whole crawl counts as failed, so the lead lands in Dead instead of being judged on a block page.

The cart signal is a regular expression that matches cart links (`/kosar`, `/cart`, `/checkout`, `/penztar`, `shop_cart`) and "kosárba" buttons:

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

A signal matches when it matches on any single page. See [signals](../crawling-enrichment/signals.md) for the kinds (`contains`, `contains_any`, `pattern`) and for backfilling a new signal over pages already crawled.

## The default scrape profile

```json
{
  "name": "default",
  "is_default": true,
  "config": {
    "crawl": {
      "max_depth": 2,
      "max_pages": 30,
      "request_timeout": 10,
      "user_agent": "Mozilla/5.0 (compatible; IntelBot/1.0)",
      "follow_subdomains": false,
      "strip_query_strings": false,
      "fetch_strategy": "playwright",
      "playwright_browser": "chromium",
      "stealth_mode": true,
      "page_load_wait": "load",
      "request_delay_ms": [300, 800],
      "max_visits_per_path": 3,
      "preferred_budget": 10,
      "load_iframes": true,
      "exclude_patterns": [],
      "preferred_paths": [
        "/rolunk", "/bemutatkozas", "/cegunrol", "/kapcsolat", "ajanlat", "/contact", "/impresszum", "/imprint",
        "/csapat", "/team", "/adatvedelem", "/adatkezel", "/privacy", "/aszf", "/terms", "altalanos", "feltetel",
        "adatvedel", "/shop_help", "/shop_contact"
      ],
      "skip_extensions": [".pdf", ".jpg", ".jpeg", ".png", ".gif", ".svg", ".zip", ".xls", ".xlsx", ".doc", ".docx"],
      "screenshots": ["home", "product"]
    },
    "contacts": {
      "excluded_domains": [
        "gov.hu", "hbkik.hu", "bkik.hu", "pmkik.hu", "bokik.hu", "cskik.hu", "gymskik.hu", "fmkik.hu", "2x.png",
        "baranyabekeltetes.hu", "naih.hu"
      ],
      "generic_prefixes": ["info", "hello", "contact", "kapcsolat", "support", "sales", "admin", "office", "iroda", "titkarsag"]
    },
    "page_classification": {
      "rules": [
        {"pattern": "/(impresszum|imprint|impressum)", "type": "imprint"},
        {"pattern": "/(rolunk|about|about-us|uber-uns)", "type": "about"},
        {"pattern": "/(csapat|team|our-team)", "type": "team"},
        {"pattern": "/(adatvedelem|privacy|datenschutz)", "type": "privacy"},
        {"pattern": "/(kapcsolat|contact|kontakt)", "type": "contact"},
        {"pattern": "/(aszf|terms|agb)", "type": "terms"},
        {"pattern": "/(termek|product|products|spd)/", "type": "product"}
      ],
      "title_keywords": {
        "imprint": ["impresszum", "imprint", "impressum"],
        "about": ["rólunk", "about us", "über uns"],
        "team": ["csapat", "team"]
      },
      "default_type": "other",
      "home_paths": ["/", ""]
    },
    "checks": {
      "hu.company_info": true,
      "contacts": true,
      "page_content": true,
      "hu.phones": true,
      "social_links": true,
      "webshop.engine": true
    },
    "facts": {
      "tax_no": "hu.company_info.tax_number",
      "reg_no": "hu.company_info.registration_number",
      "legal_name": "hu.company_info.company_name",
      "webshop_engine": "webshop.engine"
    }
  }
}
```

What is specific to this pack (every key is explained on [scrape profiles](../crawling-enrichment/scrape-profiles.md)):

| Key | Pack value | Why |
|---|---|---|
| `crawl.fetch_strategy`, `stealth_mode` | `playwright`, `true` | Many Hungarian shops render with JavaScript or sit behind bot protection |
| `crawl.max_pages`, `preferred_budget` | 30, 10 | Up to 10 pages are spent on the preferred paths first (imprint, about, contact, terms, privacy), where tax and registration numbers are printed |
| `crawl.preferred_paths` | Hungarian and English page names | `/impresszum`, `/kapcsolat`, `/aszf`, `/adatvedelem`, … |
| `crawl.screenshots` | `["home", "product"]` | A 1280x800 screenshot of the homepage and of the first product page. The `product` page type exists because of the last `page_classification` rule |
| `contacts.excluded_domains` | Chambers of commerce, the data-protection authority, … | Emails of these authorities appear on many imprint pages and are not leads |
| `contacts.generic_prefixes` | Adds `kapcsolat`, `iroda`, `titkarsag` | Marks `info@`, `iroda@` and similar addresses as generic rather than personal |
| `checks` | Turns on `hu.company_info`, `hu.phones`, `webshop.engine` | The generic checks `contacts`, `page_content`, `social_links` run anyway; the Hungarian and webshop checks only run when a profile enables them |
| `facts` | Four mappings | Copies check results into company fields after a `done` crawl: field key → check result path |

## The registry enricher (beszamolo)

```json
{
  "kind": "registry",
  "name": "Hungarian company registry (beszamolo)",
  "trigger": "after_crawl",
  "refresh_after": "180 days",
  "condition": {"any": [{"field": "reg_no", "op": "exists"}, {"field": "tax_no", "op": "exists"}]},
  "writes": ["legal_name", "ceo_name", "revenue", "profit", "employees", "financial_year"],
  "config": {
    "provider": "hu_beszamolo",
    "lookup_order": ["reg", "tax"],
    "tax_number_digits": 8,
    "field_map": {
      "CompanyName": "legal_name",
      "CEO": "ceo_name",
      "Sales": "revenue",
      "Profit": "profit",
      "EmployeesNum": "employees",
      "DisclosureYear": "financial_year"
    }
  }
}
```

| Key | Meaning here |
|---|---|
| `trigger: after_crawl` | Queued after every successful crawl of a company |
| `condition` | Only when the crawl (or you) found a registration or a tax number |
| `refresh_after` | Within 180 days of a successful lookup job for a company, no new job is queued for it at all. (Separately, a job that does run reuses a cached registry record when one exists instead of calling the registry again.) |
| `writes` | Only these six fields are written, whatever else the record holds |
| `config.provider` | `hu_beszamolo`: the worker calls your beszamoloscraper service |
| `config.lookup_order` | Try the registration number first, then the tax number |
| `config.tax_number_digits` | The tax number is looked up by its first 8 digits (the taxpayer id) |
| `config.field_map` | Registry record key → field key |

Details, errors and the registry cache: [registry lookup](../crawling-enrichment/registry-lookup.md).

## The AI qualifier (Claude)

```json
{
  "kind": "ai_prompt",
  "name": "Lead qualifier",
  "trigger": "after_crawl",
  "writes": ["is_serious", "has_webshop", "profile"],
  "config": {
    "provider": "anthropic_claude",
    "model": "claude-opus-5-5",
    "inputs": ["all_urls", "page_content"],
    "system_prompt": "Your task is to read available data about this company and help with lead qualification.\n\nICP are building material and/or wholesale and/or B2B webshop companies, that presumably have an e-commerce platform, an ERP and maybe some logistics software. They should be big enough in operation that they have meaningful order numbers, and can presumably afford some custom software implementation.\n\nYou get access to links that we scraped and maybe some content. Content is auto-scraped, so might contain irrelevant data (e.g. cookie consent text).\n\nYour job is that based on the info, gather these using your best judgement:\n- does this page have a webshop?\n- is this company serious? (that is, big enough for us or micro-operator)\n- what sector does it work in?\n\nFor sectors, mention if it has a store, has b2b store, and what it sells / does. This is a free form field, you can also leave it empty if its not determinable. Examples: \"wholesale windows and doors\", \"residential building material webshop\", \"machine rental\", \"cleaning materials b2b webshop\", \"planning services\".\n\nThe output should be one JSON only, undeterminable fields can be left empty.\n\nExample output:\n{\"is_serious\": true, \"has_webshop\": true, \"profile\": \"warehouse accessories webshop\"}",
    "user_template": "all urls: [{{all_urls}}] other content: [{{page_content}}]",
    "response_schema": {
      "type": "object",
      "properties": {
        "is_serious": {"type": "boolean"},
        "has_webshop": {"type": "boolean"},
        "profile": {"type": "string"}
      },
      "required": ["is_serious"],
      "additionalProperties": false
    }
  }
}
```

| Key | Meaning here |
|---|---|
| `trigger: after_crawl`, no `condition` | Runs once after each successful crawl of every company |
| `config.provider`, `model` | Anthropic's Claude through the official SDK, model `claude-opus-5-5` |
| `config.inputs` | `all_urls`: the URLs of every crawled page, comma-separated; `page_content`: the main text of the home, about, contact and imprint pages |
| `config.user_template` | The user message; `{{all_urls}}` and `{{page_content}}` are replaced by the inputs |
| `config.response_schema` | Claude must answer with this JSON shape (structured output). `is_serious` is required; `additionalProperties: false` keeps stray keys out |
| `writes` | The answer's `is_serious`, `has_webshop` and `profile` become AI facts on the company; blank answers are left out |

A typical answer, which becomes three field values:

```json
{"is_serious": true, "has_webshop": true, "profile": "residential building material webshop"}
```

The profile takes screenshots, but the qualifier does not send them. Add `"images": ["home", "product"]` to `config` if you want Claude to see them (costs more tokens). Other options (`effort`, `max_tokens`, `fallbacks`) are on [AI enrichers](../crawling-enrichment/ai-enrichers.md).

## The pipelines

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

| Stage | Kind | Automatic | Meaning |
|---|---|---|---|
| New | open | (first stage, rules may move leads out) | Just enrolled, data still arriving |
| Strong | open | yes | Rules say: complete data and a webshop. Review first |
| Needs check | open | yes | Crawled, but something is missing |
| Qualified | open | no | You decided to contact it |
| Contacted, Replied, Meeting | open | no | Outreach progress |
| Handed to sales | won | no | Outcome: it became a deal |
| Dead | lost | yes | Outcome: no pages or blocked site |
| Disqualified | lost | no | Outcome: you decided it does not fit |
| Alternative services | lost | no | Outcome: not for this offer, maybe for another |

Rules keep re-sorting leads in New, Strong, Needs check and Dead as data arrives. Once you move a lead to any other stage, no rule touches it again. See [pipelines and stages](../campaigns/pipelines-stages.md).

The sales pipeline, used by [deals](../campaigns/deals.md):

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

## Triage rules for a campaign

Rules belong to a campaign, so the pack does not install any. This is the set the pack's README recommends; rules are tried top to bottom and the first match wins:

```json
[
  {"condition": {"field": "crawl_status", "op": "in", "value": ["failed", "empty"]}, "stage_key": "dead", "outcome_reason": "no pages / blocked"},
  {"condition": {"all": [
    {"field": "crawl_status", "op": "eq", "value": "done"},
    {"field": "tax_no", "op": "exists"},
    {"field": "reg_no", "op": "exists"},
    {"any": [{"field": "webshop_engine", "op": "exists"}, {"field": "has_webshop_cart", "op": "eq", "value": true}]}
  ]}, "stage_key": "strong"},
  {"condition": {"field": "crawl_status", "op": "eq", "value": "done"}, "stage_key": "needs_check", "outcome_reason": "missing data"}
]
```

| Rule | Sends the lead to | When |
|---|---|---|
| 1 | Dead (`no pages / blocked`) | The latest crawl failed (including the Mediacenter block page) or found no pages |
| 2 | Strong | Crawled, both company numbers found, and a known webshop engine or a cart. Note: `webshop_engine` is `wordpress` for any WordPress site, so a WordPress brochure site with both numbers also lands in Strong; check those in review, or test `has_webshop_cart` only |
| 3 | Needs check (`missing data`) | Crawled, but rule 2 did not match |

You can add rules on the AI or registry fields, for example `{"condition": {"field": "is_serious", "op": "eq", "value": false}, "stage_key": "dead", "outcome_reason": "too small"}` placed before rule 2. Point such rules at automatic stages: a lead a rule puts into a manual stage (say Disqualified) is never re-sorted, even if later data would change the answer. Condition syntax: [qualification rules](../campaigns/qualification-rules.md).

## What you need running

| What | Why | Setting |
|---|---|---|
| Local Supabase stack | Packs install only there for now | `npx supabase start` |
| The worker (Docker) | Crawls and signal backfills; registry lookups and the AI qualifier once their settings are filled | Start with `WORKER_KINDS=crawl,backfill`; add `registry` and `enrich` (and `send`, `sync` for email) when their settings below are in `.env` |
| beszamoloscraper (optional) | A separate service that looks companies up in the Hungarian e-beszamolo registry; the worker calls it at `BESZAMOLO_URL` with basic auth | All three of `BESZAMOLO_URL`, `BESZAMOLO_USER`, `BESZAMOLO_PASSWORD` in the worker's `.env`. Locally: `docker compose -f docker-compose.yml -f docker-compose.registry.yml up -d registry` and `BESZAMOLO_URL=http://registry:5000`; that container has no auth, but user and password must still be set (any value) |
| Anthropic API key | The AI qualifier | `ANTHROPIC_API_KEY` in the worker's `.env` |

List a kind in `WORKER_KINDS` only when its provider settings are filled. With `registry` listed but none (or only some) of the three `BESZAMOLO_*` settings, or `enrich` listed with none of `ANTHROPIC_API_KEY`, the `LLM_*` pair or `SERPAPI_KEY`, the worker refuses to start (and keeps restarting in Docker). A kind not listed at all is harmless: its jobs simply wait in the queue until a worker claims them. `provider_not_configured: anthropic_claude` appears only when `enrich` runs with another AI or Maps provider configured but no Anthropic key. See [jobs and the worker](../events-automation/jobs-worker.md).

## Do it with the API

**1. Install.** On the machine running the local stack, from the `v2` folder:

```bash
# new owner login + workspace + pack (asks for a 12+ character password)
scripts/create-workspace.sh owner@example.com "Webshop prospecting" hu-webshop

# or into an existing workspace you own
packs/install.sh hu-webshop 3f6c2a9e-8b1d-4c57-9e0a-2d4b6f8a1c3e 9a7d4e21-5c3b-4f68-8e2a-7b1c0d9f3e45
```

`create-workspace.sh` prints the owner user id and the workspace id. It is not all-or-nothing: if the pack install fails, the login and an empty workspace remain and no ids are printed. Sign in as the owner, read the id with `GET /rest/v1/workspaces?select=id,name`, then run `packs/install.sh` as above. Then start the worker for that workspace (`scripts/create-worker.sh <workspace_id> worker@example.test`, fill `worker/.env`, `docker compose up -d --build worker`).

**2. Check what was installed:**

```http
GET /rest/v1/signals?select=name,kind,fails_run&order=name
Accept-Profile: api_v1
```

```http
GET /rest/v1/pipelines?select=id,name,kind
Accept-Profile: api_v1
```

```http
GET /rest/v1/stages?pipeline_id=eq.5b2e7c10-4f3a-4d8e-9b61-0c7a2e9d4f18&order=position
Accept-Profile: api_v1
```

**3. Create a campaign on the Outreach pipeline** (a campaign needs a sender identity, see [mailboxes and sending](../outreach/mailboxes-sending.md)):

```http
POST /rest/v1/rpc/create_campaign
Content-Profile: api_v1
Content-Type: application/json

{ "p_values": { "name": "Building material webshops Q1", "pipeline_id": "5b2e7c10-4f3a-4d8e-9b61-0c7a2e9d4f18", "sender_identity_id": "c81f3a6d-2e49-4b7c-a05d-6e9b1f2c7a34" } }
```

**4. Add the triage rules** from the section above:

```http
POST /rest/v1/rpc/save_qualification_rules
Content-Profile: api_v1
Content-Type: application/json

{ "p_campaign_id": "e4a91c3b-7d25-4f08-b6e2-1a9c5d3f7b60", "p_rules": [ { "condition": { "field": "crawl_status", "op": "in", "value": ["failed", "empty"] }, "stage_key": "dead", "outcome_reason": "no pages / blocked" } ] }
```

(Send the full three-rule array; `save_qualification_rules` replaces the campaign's rules.) Then add companies and enroll them ([lead sources](../lead-sources/overview.md), [enrollments](../campaigns/enrollments.md)). Write your templates yourself ([templates and sequences](../outreach/templates-sequences.md)).

**Without the script (hosted database):** the seed is a sequence of ordinary RPC calls, in this order. Make them as the owner with the JSON on this page:

| Step | RPC | Body |
|---|---|---|
| 1 | `define_field` ×12 | `{ "p_entity": "company", "p_key": …, "p_label": …, "p_type": … }` |
| 2 | `save_signal` ×17 | `{ "p_values": { signal JSON } }` |
| 3 | `save_scrape_profile` | `{ "p_values": { profile JSON } }` (after the fields: `facts` must name existing fields) |
| 4 | `save_enricher` ×2 | `{ "p_values": { enricher JSON } }` |
| 5 | `save_pipeline` ×2 | `{ "p_values": { pipeline JSON } }` |
| 6 | `update_workspace_settings` | `{ "p_values": { "packs": { "hu-webshop": 1 } } }` (owner only) |

A full request (auth headers as in [calling the API](../api/calling-the-api.md)):

```http
POST /rest/v1/rpc/save_signal
Content-Profile: api_v1
Content-Type: application/json
apikey: <publishable key>
Authorization: Bearer <owner access token>

{ "p_values": { "name": "has_hotjar", "field_key": "has_hotjar", "label": "Hotjar", "kind": "contains", "value": "hjid:", "target": "html", "fails_run": false } }
```

The answer is the signal's id (a UUID string). Over HTTP each call is its own transaction, so a failure halfway leaves the earlier steps in place; just fix and re-run, every step is idempotent by name.

## Good to know

:::warning
The AI qualifier runs after **every** successful crawl of **every** company in the workspace, including recrawls. With `claude-opus-5-5` that is a real cost per lead. Add a `condition` (for example only when `has_webshop_cart` is true), or set `"trigger": "manual"` and run it only for the leads you pick with `run_enricher`. Make such a change in the pack's seed: a re-apply sends `trigger` again and switches a manual enricher back to `after_crawl` (an added `condition` survives, because the seed does not send one for the qualifier).
:::

:::warning
Signals and enrichers are workspace-wide. If you install a second pack in the same workspace, its campaigns also get these 17 signals and these enrichers (they run for every company). Keep different niches in different workspaces when that matters.
:::

:::tip
The signal `has_hubspot` was called `has_hubstpot` (a typo) in the old system. If you import old data, map the old name.
:::

:::note
Re-applying the pack resets every key the seed sends on its rows (matched by name); keys it does not send survive (a signal you disabled stays disabled). Changes you want to keep belong in the pack, or they are lost on the next re-apply. A stage you added to the Outreach pipeline is removed, or the install fails with `stage_in_use` if leads sit in it.
:::

## Related

- [Packs overview](./overview.md)
- [Writing your own pack](./writing-a-pack.md)
- [Signals](../crawling-enrichment/signals.md), [Scrape profiles](../crawling-enrichment/scrape-profiles.md), [Registry lookup](../crawling-enrichment/registry-lookup.md), [AI enrichers](../crawling-enrichment/ai-enrichers.md)
- [Qualification rules](../campaigns/qualification-rules.md), [Pipelines and stages](../campaigns/pipelines-stages.md)
