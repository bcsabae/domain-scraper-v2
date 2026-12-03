# Outreach worker

The Outreach CRM worker. `outreach_worker/` is the job loop (feature 2.2): it logs in as a workspace member with role
`worker`, claims jobs from the Postgres queue through `api_v1`, keeps their leases alive, completes or fails them, shuts
down gracefully and serves a health check. `intel_framework/` and `scrapers/` are the crawl engine (feature 2.1): it
crawls one website from a resolved scrape profile and returns one `CrawlOutcome` for `save_crawl_run`. The handlers
that do each job kind (2.3) live in `outreach_worker/kinds/`.

## Setup and tests

```bash
python3.12 -m venv .venv
.venv/bin/pip install --require-hashes -r requirements-dev.txt
.venv/bin/playwright install chromium
.venv/bin/pytest
.venv/bin/ruff check . && .venv/bin/ruff format --check .
.venv/bin/pip-audit -r requirements.txt
```

The integration tests (marker `integration`, run by default) need the local Supabase stack (`cd v2 && npx supabase
start`). They create a throwaway workspace with an owner and a worker login (the service key is used only by these
test fixtures), queue jobs through real RPCs, and delete everything afterwards. `pytest -m "not integration"` skips
them.

Dependencies are declared in `requirements.in` / `requirements-dev.in` and locked with hashes by
`pip-compile --generate-hashes --allow-unsafe --strip-extras`. Tests never touch the internet: browser tests crawl a
fixture site served on 127.0.0.1 with an explicit allow-private network policy, and DNS is faked where a public
address is needed.

## Running the worker locally

1. Create a worker login for a workspace (asks for a password, 12+ characters):
   `cd v2 && scripts/create-worker.sh <workspace_id> worker@example.test`
2. Export the settings and start it: `.venv/bin/python -m outreach_worker`

| Variable | Default | Meaning |
|---|---|---|
| `SUPABASE_URL` | required | API URL, e.g. `http://127.0.0.1:54321` |
| `SUPABASE_PUBLISHABLE_KEY` | required | The publishable (anon) key; the service key is refused |
| `WORKER_EMAIL`, `WORKER_PASSWORD` | required | The worker login |
| `WORKSPACE_ID` | required | Sent as `x-workspace-id` |
| `WORKER_KINDS` | required | Comma list of job kinds to claim, e.g. `crawl,backfill` |
| `WORKER_CONCURRENCY` | `crawl=2`, others 4 | Jobs running at once per kind, e.g. `crawl=2,send=4` |
| `WORKER_NAME` | `<host>-<pid>` | Prefix of the lease holder name; every claim uses `<WORKER_NAME>:<random>` |
| `LEASE_SECONDS` | `300` | Lease per claim and renewal (min 30); renewed every lease/3, each renewal times out after lease/6 |
| `POLL_SECONDS` | `5` | Idle poll interval; claim errors back off from it (doubling, max 60 s) |
| `SHUTDOWN_GRACE_SECONDS` | `30` | After SIGTERM/SIGINT, how long running jobs may finish |
| `HEALTH_HOST`, `HEALTH_PORT` | `127.0.0.1`, `8080` | Health endpoint |
| `WORK_DIR` | `<tmp>/outreach-worker` | Each job gets its own folder here, removed afterwards |
| `BESZAMOLO_URL`, `BESZAMOLO_USER`, `BESZAMOLO_PASSWORD` | none | beszamoloscraper base URL and basic auth; needed when `registry` is claimed |
| `LLM_BASE_URL`, `LLM_API_KEY` | none | OpenAI-compatible endpoint (`<base>/chat/completions`) and key for `openai_compatible_llm` enrichers |
| `SERPAPI_KEY` | none | SerpAPI key for `serpapi_maps` enrichers. `enrich` needs the LLM pair, this key, or both; a provider without settings fails its jobs with `provider_not_configured: <provider>` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | none | The Google OAuth client the mailboxes were connected with; needed when `send` or `sync` is claimed |

The worker refuses to start (exit 2) on invalid settings, when a kind in `WORKER_KINDS` has no handler or when the
health port cannot be bound, and exits 1
when the login is rejected. Secrets are never logged; values the worker reads (password, tokens, `read_secret`
results) are masked in job error messages.
Masking covers each secret's raw, URL-quoted and JSON-escaped forms. Provider handlers also mask their own failure
texts (provider credentials, refreshed Gmail tokens) before they reach the loop, and every failure reason names the
service and HTTP status only, never a URL or response body. 429, 5xx, 408 and network errors retry; 401/403 and
other 4xx fail at once.

`GET /health` answers 200 with `{status, worker, logged_in, stopping, running {kind: n}, limits, last_poll_at,
api_failures, last_api_error}` when the worker is logged in and had a successful API round trip within 3 ×
`POLL_SECONDS` (a claim; when every slot is busy, a lease renewal within lease/3 + 3 × `POLL_SECONDS`), else 503. Claim
and renewal failures show in `api_failures` / `last_api_error`.

### Job loop rules

- Claims per kind only for that kind's free slots (`claim_jobs([kind], free, holder, lease)`, a fresh holder name per
  claim); a freed slot is claimed again at once, otherwise every `POLL_SECONDS`. One kind's failing claim does not
  stop the others; any failure backs off the next cycle.
- Each job runs in its own thread with a `JobControl`: `worker` (the holder name, for `save_*` RPCs), `work_dir`,
  `stopping` and `cancelled` events, and `rpc`, `upload`, `download`, `delete`, `read_secret`. `upload` and `delete`
  are refused once `cancelled` is set. Handlers are `handler(job, control) -> result` and raise `JobFailure(reason, retry)` for
  expected failures.
- Result → `complete_job`; `JobFailure` → `fail_job(reason, retry)`; any other exception → `fail_job(retry=true)` with
  `<ExceptionType>: <message>`. Reasons are masked and cut to 300 characters. A result the database refuses with
  `22023` (e.g. `field_not_writable`) fails the job without retry; other refusals are left to the lease. A claimed job
  that cannot start (no handler, no work dir) is failed with retry.
- The lease is renewed every lease/3 for the whole run, by the job's own holder name. `lease_lost`, `job_not_running`
  or `job_not_found`, or a local timer at the lease deadline, sets `cancelled` and drops the outcome. A lost job keeps
  its slot until its thread ends.
- Reporting retries transient errors for at most one lease, then stops renewing so the lease expires and pg_cron
  requeues the job.
- SIGTERM/SIGINT: stop claiming and set `stopping`; after `SHUTDOWN_GRACE_SECONDS` set `cancelled` and
  `release_job` every job still running (requeued at once, attempt not counted; `fail_job(retry=true,
  worker_shutdown)` only if the database has no `release_job`), exit 0.

## Job kinds

`outreach_worker/kinds/build_registry(settings)` builds a handler for each kind in `WORKER_KINDS` from the list
`HANDLER_FACTORIES` (`(kind, factory(settings) -> handler)`); a claimed kind without a factory stops the start. The
contract of each kind is `pm/supabase_schema/JOBS.md`.

| Kind | Module | Does | Fails without retry |
|---|---|---|---|
| `crawl` | `kinds/crawl.py` | Reads the profile's `secret_refs`, runs `run_crawl_job` on `presence.url` with the default network policy (public addresses only), uploads `pages.jsonl.gz` (`application/gzip`) and screenshots (`image/jpeg`) to `crawls/<workspace_id>/<job_id>/`, then `save_crawl_run` (a `failed` run is saved too) and completes with `{crawl_run_id, status, pages, failed_pages, screenshots, uploaded_files}`. Checks `cancelled` before uploading and before saving | missing presence, `invalid_config: …` (bad profile or signals; nothing saved), `secret_unavailable: <name>` |
| `backfill` | `kinds/backfill.py` | Downloads `crawl_run.raw_path`, evaluates the one signal over the stored pages, completes with `{matched}` (the database writes the signal's field) | `signal_not_found`, `crawl_run_not_found`, `crawl_run_without_raw_file`, `raw_file_not_found`, `raw_file_unreadable`, `invalid_signal` |
| `purge` | `kinds/purge.py` | Deletes `payload.objects` from `crawls` in one Storage bulk delete (missing objects count as done); result `{deleted: n}`, n = objects Storage reports deleted | `invalid_purge_objects` |
| `webhook` | `kinds/webhook.py` | POSTs the payload as compact JSON to an `https` URL through the guarding proxy (public addresses only, checked at connect time), never following redirects, 15 s timeout, response body never read. Standard Webhooks headers `webhook-id` (job id), `webhook-timestamp`, and with a `secret_ref` `webhook-signature: v1,<base64 HMAC-SHA256(key, "{id}.{timestamp}.{body}")>` (key = the base64-decoded part of a `whsec_` secret, else the secret's UTF-8 bytes); result `{status}` for 2xx. 408, 429, 5xx, timeouts and connection errors retry | non-https URL, blocked address, 3xx, other 4xx, missing webhook, unavailable or invalid secret |
| `registry` | `kinds/registry.py`, `kinds/providers/hu_beszamolo.py` | Uses `registry_cache` when present (no call). Else, by `config.provider` (`hu_beszamolo`): `GET <BESZAMOLO_URL>/lookup?reg=` then `?tax=<first tax_number_digits digits>` in `lookup_order`; 404/422 or an answer without mapped values moves to the next lookup, 5xx/429/timeouts too (the job retries if no lookup succeeded). Maps the answer with `field_map` (whole-number strings become numbers), keeps only `writes`, then `save_registry_result({country: HU, source_url, tax_no, reg_no, values})`; result `{source: cache\|registry, fields}` | `registry_result_empty` (nothing saved), `registry_identifier_missing`, `registry_auth_rejected`, `provider_not_configured`, `invalid_enricher_config: <keys>` |
| `enrich` (AI) | `kinds/enrich.py`, `kinds/providers/openai_llm.py`, `kinds/prompt_inputs.py` | `openai_compatible_llm`: inputs `all_urls` (URLs of the pages in `crawl_run.raw_path`, joined with `,`), else the crawl extract of that name, else the company field (JSON text when not a string; empty when the crawl lacks it). Fills `{{name}}` in `user_template`, POSTs `{model, messages [system, user], response_format json_schema "response"}`, validates `choices[0].message.content` against `response_schema`; result `{values}` limited to `writes`, blank and null answers left out. Malformed or invalid output, 429, 5xx and timeouts retry | `crawl_run_required: <input>`, `prompt_input_missing`, invalid config or schema, 401/403/other 4xx |
| `enrich` (Maps) | `kinds/providers/serpapi_maps.py` | `serpapi_maps`: SerpAPI `google_maps` search for `payload.query` with `ll` (`@lat,lng,zoomz`) or `location` + `z` (`config.zoom`, default 13), `hl`; pages of 20 up to `config.max_results` (default 20, max 120), de-duplicated by place. Result `{companies [{values {name, phone (E.164 only), address, country (config.country)}, presences [maps place_id, website as domain, or facebook/linkedin/other for profile hosts]}]}`; the database creates them and enrolls them in `campaign_id` | `query_required`, `serpapi_search_failed`, 401/403/other 4xx, invalid config |
| `send` | `kinds/gmail_send.py`, `kinds/mail_format.py`, `kinds/providers/gmail.py` | Reads the mailbox token (`read_secret`), refreshes it with google-auth, checks `users/me/profile` is `login_email`, builds the MIME message (plain text, plus an HTML alternative with `<br>--<br>signature_html` when the sender has a signature; From `display_name <email>`; `In-Reply-To`/`References` and `threadId` when set). `create_draft` → `{provider_draft_id, rfc822_message_id, thread_id}`; `send` sends the message's draft if it has one, else the raw message → `{provider_message_id, rfc822_message_id, thread_id, sent_at}` (details read after sending; a failed read never fails a sent message) | `mailbox_reauth_required` (invalid grant, 401), `mailbox_account_mismatch`, `mailbox_not_connected`, `draft_not_found`, `invalid_send_action`, `invalid_message_headers`, 403 without rate limit |
| `sync` | `kinds/gmail_sync.py` | Same login and mailbox check. With `sync_cursor`: Gmail history (`messageAdded`) from it; without one, or when the history expired (404): messages of the last 14 days, cursor = the profile `historyId`. Skips drafts, spam and trash; per sender identity, mail it sent is `out`, mail to it (To/Cc) from others is `in` (plain-text body, HTML converted when there is no text part). One `save_messages` per identity; only the last carries the new cursor. Result `{messages, saved, cursor, full_sync}`; the database de-duplicates | as `send` |

## Layout

| Path | Contents |
|---|---|
| `outreach_worker/settings.py` | Environment settings (`load_settings`), per-kind limits |
| `outreach_worker/auth.py`, `client.py` | Password login and token refresh; `ApiClient`: `rpc`, typed worker RPCs, Storage `upload`/`download`/`delete` (bucket `crawls`), `read_secret`; PostgREST errors as `LeaseLost`, `Forbidden`, `NotFound`, `Invalid` (22023 only), `Rejected` (anything else), `ContractViolation`, `ApiUnavailable` (`errors.py`) |
| `outreach_worker/ports.py` | `JobApi` (what handlers may call) and `QueueApi` (what the loop calls) |
| `outreach_worker/handlers.py` | `HandlerRegistry`, `JobControl`, `JobFailure`, `JobCancelled` |
| `outreach_worker/loop.py`, `runs.py`, `lease.py`, `heartbeat.py`, `failures.py` | Claiming and shutdown (`Worker`), one job's run and outcome (`JobRun`), lease renewal and local expiry (`LeaseKeeper`), API contact for health, failure texts |
| `outreach_worker/kinds/` | Job kind handlers and `build_registry` (see Job kinds) |
| `outreach_worker/kinds/providers/` | External services: `hu_beszamolo`, `openai_llm`, `serpapi_maps`, `gmail` (+ `google_transport` for google-auth over httpx), shared HTTP failure mapping (`http_calls`) and failure masking (`masking`) |
| `outreach_worker/health.py`, `app.py` | Health endpoint; start-up, signals and `python -m outreach_worker` |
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
