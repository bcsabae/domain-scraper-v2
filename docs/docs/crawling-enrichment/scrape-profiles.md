---
title: "Scrape profiles"
sidebar_position: 2
description: "Configure what the worker crawls on a company website, which checks and screenshots it runs, and which facts it writes."
---

# Scrape profiles

:::tip TL;DR
A scrape profile is the JSON that tells the worker how to crawl a website (pages, depth, browser, preferred paths), which checks and screenshots to run, and which check results become fields. Save one with `save_scrape_profile`, queue crawls with `queue_crawl`, and read results from the `crawl_runs` view.
:::

## When you need this

- Once per workspace, to set the **default profile** (a pack usually does this for you).
- Per campaign, when one campaign needs something different: deeper crawls, other screenshots, an extra check. You save a second profile with only the differences and set it as the campaign's `scrape_profile_id` (see [campaigns](../campaigns/campaigns.md)).
- When you need to route crawls through a proxy (a secret reference).

## How it works

### Layering: code defaults, workspace default, campaign profile

Every crawl resolves its configuration from three layers, later ones winning:

```mermaid
flowchart LR
  A["Worker code defaults"] --> B["Workspace default profile<br/>(is_default: true)"] --> C["Campaign profile<br/>(campaign.scrape_profile_id)"] --> D["Secrets<br/>(secret_refs)"] --> E["Config used for this crawl"]
```

- **Objects merge, lists replace.** A campaign profile with `{"crawl": {"max_pages": 50}}` changes only `max_pages`; everything else comes from the default. But a campaign profile with `"preferred_paths": ["/kapcsolat"]` replaces the default's whole list.
- `checks` and `facts` are objects, so they merge key by key: a campaign profile can switch one check off with `"webshop.engine": false` and keep the rest.
- **Secrets do not layer.** `secret_refs` come only from the profile the crawl uses: a campaign profile does not inherit the default's `proxy_url`; repeat the reference in every profile that needs it.
- `preferred_budget` must stay below `max_pages`. `save_scrape_profile` checks this only inside one profile; if the merged layers break it, the worker silently lowers `preferred_budget` to `max_pages − 1`.
- Each workspace has exactly one default profile. The first profile you save becomes the default; saving another with `"is_default": true` moves the flag.
- The configuration actually used (secrets redacted, plus the signals and worker version) is recorded on every crawl run.

### When crawls are queued

| Trigger | Profile used |
|---|---|
| A company is enrolled in a campaign and has never been crawled | The campaign's `scrape_profile_id`, else the workspace default |
| You call `queue_crawl` | The `p_profile_id` you pass, else the workspace default |
| The recrawl schedule (workspace setting `recrawl_after_days`) | Always the workspace default |

The recrawl schedule covers every `domain` website of every non-archived, non-merged company in the workspace, enrolled or not, including websites that were **never** crawled.

One crawl is queued per website (each `domain` presence of the company). A crawl that is already queued or running for that website is not queued again. Companies without a website are skipped.

### Crawl statuses

| Status | Meaning | What happens next |
|---|---|---|
| `done` | At least one page was crawled (and no blocking signal matched) | Signals and facts are written, `after_crawl` enrichers are queued, rules re-run |
| `empty` | No page could be fetched (dead domain, every page timed out or was refused) | Rules re-run (they can send the lead to Dead via `crawl_status`); no fields, no enrichers |
| `failed` | The run ended with an error: `blocked_by_signal: <names>` (see [signals](signals.md)), `run_deadline_exceeded`, `run_crashed: …`, `job_cancelled` | Same as `empty`. Signals and extracts of a blocked run are still stored on the run |

A job can also fail **before** any crawl run exists, for example `invalid_config: …` (a profile the worker cannot use), `secret_unavailable: proxy_url`, or a refused save. Then there is no new row in `crawl_runs`; the reason shows on the job (`campaign_board.latest_jobs.crawl.last_error`, or the `jobs` view).

## Configure it

The complete default profile of the [hu-webshop pack](../packs/hu-webshop.md) (`v2/packs/hu-webshop/seed.sql`):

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

A campaign profile only needs the differences. For example, a deeper crawl with an extra screenshot and no webshop check:

```json
{
  "name": "deep-imprint",
  "config": {
    "crawl": {"max_depth": 3, "max_pages": 60, "screenshots": ["home", "imprint"]},
    "checks": {"webshop.engine": false}
  }
}
```

### Top-level keys

| Key | Meaning | Default |
|---|---|---|
| `id` | Update this profile. Without `id`, a profile with the same `name` is updated, else a new one is created | none |
| `name` | Unique name in the workspace | required for a new profile |
| `is_default` | Make this the workspace default (the old default loses the flag) | `true` for the first profile, else unchanged |
| `config` | The configuration below; replaced as a whole when sent | `{}` |
| `secret_refs` | Secret references, see [Secrets](#secrets-proxy) | `{}` |

### `config.crawl`

| Key | Meaning | Code default |
|---|---|---|
| `max_depth` | How many links deep to follow from the home page (0 = home page only) | `3` |
| `max_pages` | Maximum pages per crawl | `100` |
| `request_timeout` | Seconds per page fetch | `5` |
| `run_deadline_seconds` | Hard limit for the whole crawl; when unset it is computed from `max_pages`, timeouts, delays and screenshots | computed |
| `user_agent` | User-Agent header | `Mozilla/5.0 (compatible; IntelBot/1.0)` |
| `follow_subdomains` | Also follow links to the company's own subdomains: crawling `example.hu` then also visits `shop.example.hu` and `blog.example.hu`. Links to other websites are never followed, either way | `false` |
| `strip_query_strings` | Treat `?a=1` and `?a=2` as the same page | `false` |
| `fetch_strategy` | `httpx` (plain HTTP, fast), `playwright` (real Chromium, runs JavaScript), `auto` (HTTP first, Chromium when it fails) | `auto` |
| `playwright_browser` | Only `chromium` | `chromium` |
| `stealth_mode` | Hide common headless-browser fingerprints | `true` |
| `page_load_wait` | When a Chromium page counts as loaded: `commit`, `domcontentloaded`, `load`, `networkidle` | `networkidle` |
| `request_delay_ms` | Random pause between pages, `[min, max]` in milliseconds | `[500, 1500]` |
| `max_visits_per_path` | At most this many pages with the same path (e.g. the same listing with different query strings) | unlimited |
| `preferred_paths` | Regular expressions (case-insensitive) matched against link paths; matching links are crawled first | `[]` |
| `preferred_budget` | The last N page slots are kept for preferred links only. Must be smaller than `max_pages` | `0` |
| `exclude_patterns` | Regular expressions (case-insensitive) on the path; matching links are never followed | `[]` |
| `skip_extensions` | Links ending in these extensions are skipped | `.pdf`, images, office files, `.zip` |
| `load_iframes` | Include iframe content in a Chromium page | `true` |
| `screenshots` | Page types to screenshot, e.g. `["home", "product"]`; see [Screenshots](#screenshots-and-raw-pages) | `["home"]` |

### `config.contacts`

| Key | Meaning | Code default |
|---|---|---|
| `excluded_domains` | Email addresses on these domains (and their subdomains) are ignored | `[]` |
| `generic_prefixes` | Local parts that make an address generic (`info@`, `office@`); generic addresses go to `generic_contacts` | `info`, `hello`, `contact`, `support`, `sales`, `admin`, `office` |

Found addresses are listed on the crawl run for you to pick from (see [companies and contacts](../data-model/companies-contacts.md)); a crawl never creates contacts by itself.

### `config.page_classification`

Every crawled page gets a type, used by checks, screenshots and AI inputs. A path in `home_paths` is `home`; else the first `rules` entry whose `pattern` (regular expression, case-insensitive) matches the path wins; else a `title_keywords` match on the page title; else `default_type`.

| Key | Meaning | Code default |
|---|---|---|
| `rules` | `[{pattern, type}]`, checked in order | English rules for imprint, about, team, privacy, contact, terms |
| `title_keywords` | `{type: [keywords]}` matched in the page `<title>` | imprint, about, team |
| `default_type` | Type of unmatched pages | `other` |
| `home_paths` | Paths that are the home page | `["/", ""]` |

The code defaults are English only; the hu-webshop pack adds the Hungarian rules and a `product` rule so that its `product` screenshot works. `rules` is a list, so a campaign profile that sends its own `rules` **replaces** the pack's whole list: copy the rules you want to keep (especially the `product` rule, or the `product` screenshot is never taken).

### `config.checks`

Checks extract structured data from the crawled pages into the run's `extracts`. Names are `true` (on) or `false` (off).

| Check | Default | Extract key and shape |
|---|---|---|
| `contacts` | on | `contacts`, `generic_contacts`: `[{email, page_url}]` |
| `page_content` | on | `page_content`: `{home: [text], about: [...], contact: [...], imprint: [...]}` (main text of those page types) |
| `social_links` | on | `social_links`: `{facebook, instagram, linkedin}` (first URL of each) |
| `hu.company_info` | off | `hu.company_info`: `{tax_number, registration_number, company_name}` (Hungarian tax number `12345678-2-42`, registration number `01-09-123456`, legal name with a Kft/Bt/Zrt/... form), read from imprint, terms, privacy, about, contact, home pages first |
| `hu.phones` | off | `hu.phones`: `[{phone, page_url}]` (Hungarian numbers as `+36…`) |
| `webshop.engine` | off | `webshop.engine`: `shopify`, `shoprenter`, `wordpress` or `unas` |

Generic checks have no prefix and are on by default; pack checks carry the pack's namespace (`hu.`, `webshop.`) and run only when a profile turns them on. A check that crashes on a site is listed in `stats.check_errors`; the crawl still succeeds.

### `config.facts`

Copies values from `extracts` into company fields: `{field_key: "dotted.extract.path"}`.

- The path starts with an extract key (the longest matching one, so `hu.company_info.tax_number` reads key `hu.company_info`, then `tax_number`) and descends into objects and list positions (`hu.phones.0.phone`).
- A path that finds nothing writes nothing.
- Every key must be a core company field (`name`, `legal_name`, `tax_no`, `reg_no`, `phone`, `address`) or a defined company field ([`define_field`](../data-model/fields-facts.md)).
- Facts are written only for `done` runs, with source `crawl`, so a registry, AI or manual value of the same field wins.

### Secrets (proxy)

`secret_refs` maps a secret name to a Vault reference. The only secret name the worker uses is `proxy_url`; `save_scrape_profile` accepts any name, but any other name fails every crawl with that profile with `invalid_config: unknown secret: <name>`. `proxy_url` is an `http://` proxy (optionally with credentials) that every crawl request goes through. The owner stores the value first with `store_secret`, then references it:

```http
POST /rest/v1/rpc/store_secret
Content-Profile: api_v1
Content-Type: application/json

{ "p_kind": "profile", "p_key": "proxy", "p_value": "http://user:pass@proxy.example.com:3128" }
```

It returns the reference, `"<workspace_id>:profile:proxy"`. Then:

```json
{
  "name": "via-proxy",
  "config": {"crawl": {"fetch_strategy": "playwright"}},
  "secret_refs": {"proxy_url": "3f6c9a2e-1b7d-4c55-9e0a-7d2f4b8c1a90:profile:proxy"}
}
```

The `scrape_profiles` view shows only the secret names (`secret_names: ["proxy_url"]`), never the values.

## Do it with the API

### Save a profile

```http
POST /rest/v1/rpc/save_scrape_profile
Content-Profile: api_v1
Content-Type: application/json

{ "p_values": { "name": "deep-imprint", "config": { "crawl": { "max_depth": 3, "max_pages": 60 } } } }
```

Returns the profile id. Errors:

| Code | Meaning |
|---|---|
| `invalid_profile_config` | Unknown key, wrong type or value (e.g. `max_page`, `fetch_strategy: "curl"`, a screenshot kind with a dot), `request_delay_ms` not ordered (detail `request_delay_ms`), or `preferred_budget` not below `max_pages` (detail `preferred_budget`) |
| `unknown_field` | A `facts` key is not a company field |
| `invalid_secret_ref` | A `secret_refs` value is not a profile secret of this workspace |
| `scrape_profile_not_found` | The `id` does not exist |
| `default_scrape_profile_required` | You set `is_default: false` on the only default profile; make another profile the default instead |

Changing `secret_refs` needs the owner role. Some things are only checked by the worker, when a crawl runs, and fail that crawl job with `invalid_config: …` (nothing is saved): unknown check names (`unknown checks: …`), regular expressions that do not compile in `preferred_paths`, `exclude_patterns` or `page_classification.rules[].pattern`, and unknown secret names.

Read profiles:

```http
GET /rest/v1/scrape_profiles?select=id,name,is_default,config,secret_names
Accept-Profile: api_v1
```

### Queue crawls

```http
POST /rest/v1/rpc/queue_crawl
Content-Profile: api_v1
Content-Type: application/json

{ "p_company_ids": ["0b6f3c1e-8a4d-4f2b-9c71-5e2a1d9f7b30"], "p_profile_id": null }
```

Returns how many crawls were queued (one per website, `0` when they are already queued). `p_profile_id` is optional; without it the workspace default is used. Errors: `company_not_found`, `scrape_profile_not_found`.

### Turn on recrawls

```http
POST /rest/v1/rpc/update_workspace_settings
Content-Profile: api_v1
Content-Type: application/json

{ "p_values": { "recrawl_after_days": 90 } }
```

Once a day (03:17, pg_cron) every website whose last crawl is older than that many days, and whose company is not archived, is crawled again with the default profile. `null` turns it off. Owner only.

### Read crawl results

```http
GET /rest/v1/crawl_runs?company_id=eq.0b6f3c1e-8a4d-4f2b-9c71-5e2a1d9f7b30&order=created_at.desc&limit=1
Accept-Profile: api_v1
```

```json
[
  {
    "id": "5d1a7c3e-2f9b-4e6a-8c0d-1b3e5f7a9c21",
    "company_id": "0b6f3c1e-8a4d-4f2b-9c71-5e2a1d9f7b30",
    "presence_id": "e4c2a8f1-6b3d-4d7e-9a15-2c8f0b6d4e93",
    "identifier": "example-shop.hu",
    "job_id": "9a7e5c3b-1d2f-4a6b-8e0c-3f5d7b9a1c42",
    "scrape_profile_id": "c1d3e5f7-a9b2-4c6d-8e0f-1a3b5c7d9e24",
    "status": "done",
    "error": null,
    "signals": {"has_webshop_cart": true, "has_fb_pixel": false, "blocked_mediacenter": false},
    "extracts": {
      "contacts": [{"email": "bela@example-shop.hu", "page_url": "https://example-shop.hu/kapcsolat"}],
      "generic_contacts": [{"email": "info@example-shop.hu", "page_url": "https://example-shop.hu/impresszum"}],
      "hu.company_info": {"tax_number": "12345676-2-42", "registration_number": "01-09-123456", "company_name": "Example Shop Kft."},
      "hu.phones": [{"phone": "+3612345678", "page_url": "https://example-shop.hu/kapcsolat"}],
      "webshop.engine": "shoprenter"
    },
    "stats": {
      "pages": 24,
      "page_types": {"home": 1, "contact": 1, "imprint": 1, "product": 9, "other": 12},
      "failed_pages": [{"url": "https://example-shop.hu/akcio", "depth": 1, "reason": "timeout"}],
      "skipped_pages": [],
      "skipped_candidates": [],
      "check_errors": {},
      "screenshot_errors": [],
      "screenshots_missing": []
    },
    "screenshots": [
      {"url": "https://example-shop.hu/", "kind": "home", "path": "3f6c…/9a7e…/home.jpg", "w": 1280, "h": 800},
      {"url": "https://example-shop.hu/termek/fuggony", "kind": "product", "path": "3f6c…/9a7e…/product.jpg", "w": 1280, "h": 800}
    ],
    "raw_bytes": 1843021,
    "started_at": "2026-12-04T09:12:03Z",
    "finished_at": "2026-12-04T09:13:41Z",
    "created_at": "2026-12-04T09:13:41Z"
  }
]
```

The `stats` keys:

| Key | Meaning |
|---|---|
| `pages`, `page_types` | Pages crawled, and how many of each page type |
| `failed_pages` | `[{url, depth, reason}]` pages that could not be fetched (timeouts, HTTP errors, refused addresses such as `blocked_port: …`) |
| `skipped_pages` | `[{url, depth, reason}]` pages fetched but not kept; reason `crawl_raw_bytes_exceeded` when the crawl's 50 MiB HTML limit was reached |
| `skipped_candidates` | Preferred links (matching `preferred_paths`) that were found but not crawled because `max_pages` ran out; raise `max_pages` or `preferred_budget` if important pages land here |
| `check_errors` | `{extract key: error}` for checks that crashed |
| `screenshot_errors`, `screenshots_missing` | Screenshots that failed, and kinds with no page of that type |

For the lead list you rarely need this view: `campaign_board` carries `crawl_status`, `crawl_error` and `crawl_finished_at` of each lead's latest crawl, and `company_detail.latest_crawl` the summary.

### Screenshots and raw pages

Files go to the private Storage bucket `crawls`, one folder per crawl job:

| File | Path | Content |
|---|---|---|
| Raw pages | `<workspace_id>/<job_id>/pages.jsonl.gz` | Gzipped JSON lines, one per page: `url`, `depth`, `page_type`, `fetched_at`, `links`, `emails`, `html`, `text` |
| Screenshot | `<workspace_id>/<job_id>/<kind>.jpg` | 1280×800 JPEG of the first crawled page of that page type |

A screenshot kind is a page type from `page_classification`. A kind the crawl never met is listed in `stats.screenshots_missing`; a screenshot that fails is in `stats.screenshot_errors`. Neither fails the crawl.

Members of the workspace can download the files with their normal login:

```http
GET /storage/v1/object/crawls/3f6c9a2e-1b7d-4c55-9e0a-7d2f4b8c1a90/9a7e5c3b-1d2f-4a6b-8e0c-3f5d7b9a1c42/home.jpg
Authorization: Bearer <access token>
```

Files are deleted automatically (a `purge` job) when their crawl run is deleted, for example when you erase a company.

## Good to know

:::warning
Recrawls always use the **workspace default** profile, not the campaign's. If a campaign relies on its own profile (an extra check or screenshot), recrawl those companies yourself with `queue_crawl` and that profile's id.
:::

:::warning
Recrawls also crawl every website that was never crawled, including companies that are in no campaign (imports, Maps results without a campaign). Turning on `recrawl_after_days` in a large workspace can queue thousands of crawls the next night.
:::

:::tip
Turn on `follow_subdomains` when a company runs its shop or contact pages on a subdomain (`shop.example.hu`, `webaruhaz.example.hu`). Those pages then share the crawl's `max_pages` budget with the main site, so raise `max_pages` a little. Sites with a big blog or help-center subdomain can fill the budget there; keep it `false` for those.
:::

:::warning
A `facts` mapping writes into a typed field. If the extracted value does not fit the field type (for example a text into a `number` field), the database refuses the whole crawl save (`invalid_field_value`) and the crawl job fails. Map only into fields of the matching type.
:::

:::tip
`fetch_strategy: "playwright"` is slower but sees what a visitor sees (JavaScript shops, cookie walls). `httpx` is enough for simple sites and much cheaper. `auto` tries HTTP first.
:::

:::note
The worker only crawls public addresses on ports 80, 443, 8080 and 8443, keeps at most 10 MiB of HTML per page and 50 MiB of HTML per crawl. Pages that would push a crawl over that 50 MiB size limit are listed in `stats.skipped_pages` (`crawl_raw_bytes_exceeded`); this is separate from `max_pages`.
:::

## Related

- [Signals](signals.md)
- [Enrichers](enrichers.md)
- [Campaigns](../campaigns/campaigns.md) (`scrape_profile_id`)
- [Qualification rules](../campaigns/qualification-rules.md) (`crawl_status`)
- [Jobs and the worker](../events-automation/jobs-worker.md)
