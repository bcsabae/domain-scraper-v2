# Outreach worker: crawl engine

The crawl engine of the Outreach CRM worker (feature 2.1). It crawls one website from a resolved scrape profile and
returns one `CrawlOutcome` for `save_crawl_run`. The job loop (2.2) and the handlers that upload files and call the
RPCs (2.3) build on it.

## Setup and tests

```bash
python3.12 -m venv .venv
.venv/bin/pip install --require-hashes -r requirements-dev.txt
.venv/bin/playwright install chromium
.venv/bin/pytest
.venv/bin/ruff check . && .venv/bin/ruff format --check .
.venv/bin/pip-audit -r requirements.txt
```

Dependencies are declared in `requirements.in` / `requirements-dev.in` and locked with hashes by
`pip-compile --generate-hashes --allow-unsafe --strip-extras`. Tests never touch the internet: browser tests crawl a
fixture site served on 127.0.0.1 with an explicit allow-private network policy, and DNS is faked where a public
address is needed.

## Layout

| Path | Contents |
|---|---|
| `crawl_job.py` | `run_crawl_job(url, context_config, secrets, signals, output_dir, object_prefix, policy=None)`: resolves the config (code defaults → default profile → campaign profile → secrets), parses signals and runs the isolated crawl |
| `intel_framework/config.py` | Profile models, merge (objects merge, lists replace), validation (`ConfigError`) |
| `intel_framework/signals.py` | Signal definitions (`contains`, `contains_any`, `pattern`; `html` or `text`; `fails_run`) |
| `intel_framework/crawler.py`, `urls.py`, `parsing.py` | Frontier, URL filtering, page parsing and classification |
| `intel_framework/fetching.py`, `browser.py` | httpx and Playwright fetches; every Playwright fetch runs in its own killable process |
| `intel_framework/network.py` | Network policy: resolve, refuse non-public addresses (incl. IPv6 forms embedding IPv4), connect to a checked address |
| `intel_framework/guard_proxy.py`, `proxy_wire.py` | The guarding proxy every httpx and Chromium request goes through, and its wire format |
| `intel_framework/isolation.py` | `run_isolated`: a spawned process in its own session, killed with its process group at a deadline |
| `intel_framework/page_store.py` | Gzipped JSONL of every crawled page and the reader used by backfills |
| `intel_framework/screenshots.py` | 1280x800 JPEG viewport screenshots of the first page of each configured page type |
| `intel_framework/storage.py` | Storage object names: `<workspace_id>/<job_id>/pages.jsonl.gz`, `<workspace_id>/<job_id>/<kind>.jpg` |
| `intel_framework/runner.py`, `outcome.py` | `run_crawl` / `run_crawl_isolated` and the `CrawlOutcome` model (`uploads()` lists local file → object name) |
| `scrapers/core`, `scrapers/hu`, `scrapers/webshop` | Checks, grouped by pack; `scrapers/registry.py` merges them |

## Checks

Core checks are enabled by default; pack checks only when a profile enables them (`checks: {name: true}`). Any check
can be disabled with `false`.

| Check | Module | Extract keys | Page types read |
|---|---|---|---|
| `contacts` (default) | `scrapers/core/contacts.py` | `contacts`, `generic_contacts` | all pages |
| `page_content` (default) | `scrapers/core/page_content.py` | `page_content` | `home`, `about`, `contact`, `imprint` |
| `social_links` (default) | `scrapers/core/social_links.py` | `social_links` | all pages |
| `company_info` | `scrapers/hu/company_info.py` | `company_info` | numbers: `imprint`, `terms`, `privacy`, `about`, `contact`, `home`, then `other`/`product`; name: `imprint`, `about`, `privacy`, `terms`, then `other`/`product` |
| `phones` | `scrapers/hu/phones.py` | `phones` | all pages |
| `webshop_engine` | `scrapers/webshop/engine.py` | `webshop_engine` | all pages |

Page types come from the profile's `page_classification` (plus `home`); a type a check reads but the profile never
assigns is simply never matched.

## Network policy

`NetworkPolicy()` (the default) blocks every non-public address after DNS: private, loopback, link-local, shared,
reserved, multicast, site-local `fec0::/10`, IPv4-compatible `::/96`, Teredo and local-use NAT64 `64:ff9b:1::/48`;
IPv4-mapped, 6to4 and NAT64 `64:ff9b::/96` addresses are judged by the IPv4 address they embed.

Every fetch (httpx and Chromium) and every screenshot runs a guarding proxy in its own process. Chromium is launched
with that proxy for all traffic, loopback included (`<-loopback>`), and with WebRTC limited to proxied traffic
(`--force-webrtc-ip-handling-policy=disable_non_proxied_udp`); httpx uses it with `trust_env=False`. For every
connection the proxy resolves the destination once, refuses it unless every answer is public, and connects to the
checked addresses in order, so a DNS answer that changes between check and connect cannot get through. Redirect hops,
WebSockets, prefetches and beacons are separate connections and are checked the same way.

Only a refused main-frame navigation (including redirect hops) fails a page; refused images, scripts, frames or
trackers are simply not loaded. httpx reads a response for at most `request_timeout` seconds in total and at most
`MAX_BODY_BYTES` (10 MiB); either limit fails the page.

A profile secret `proxy_url` (an `http://` URL, optionally with credentials) makes the guarding proxy chain to that
upstream proxy. The upstream proxy must itself be on a public address (the guard refuses it otherwise and reports
`blocked_upstream_proxy`). The destination name is still resolved and checked locally first, but the upstream proxy
does its own DNS resolution, so the connect-time pinning applies only to the hop to the upstream proxy.

`NetworkPolicy(allow_private=True)` exists for tests and cannot be set from a profile.

## Config notes

Only Chromium is supported (`playwright_browser: chromium`). When the merged profile layers leave
`preferred_budget >= max_pages`, the budget is clamped to `max_pages - 1` and a warning is logged.
