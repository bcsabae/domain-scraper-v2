# Outreach worker

The Outreach CRM worker. `outreach_worker/` is the job loop (feature 2.2): it logs in as a workspace member with role
`worker`, claims jobs from the Postgres queue through `api_v1`, keeps their leases alive, completes or fails them, shuts
down gracefully and serves a health check. `intel_framework/` and `scrapers/` are the crawl engine (feature 2.1): it
crawls one website from a resolved scrape profile and returns one `CrawlOutcome` for `save_crawl_run`. The handlers
that do each job kind (2.3) plug into the loop.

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

The worker refuses to start (exit 2) on invalid settings, when a kind in `WORKER_KINDS` has no handler or when the
health port cannot be bound, and exits 1
when the login is rejected. Secrets are never logged; values the worker reads (password, tokens, `read_secret`
results) are masked in job error messages.

`GET /health` answers 200 with `{status, worker, logged_in, stopping, running {kind: n}, limits, last_poll_at,
api_failures, last_api_error}` when the worker is logged in and had a successful API round trip within 3 ×
`POLL_SECONDS` (a claim; when every slot is busy, a lease renewal within lease/3 + 3 × `POLL_SECONDS`), else 503. Claim
and renewal failures show in `api_failures` / `last_api_error`.

### Job loop rules

- Claims per kind only for that kind's free slots (`claim_jobs([kind], free, holder, lease)`, a fresh holder name per
  claim); a freed slot is claimed again at once, otherwise every `POLL_SECONDS`. One kind's failing claim does not
  stop the others; any failure backs off the next cycle.
- Each job runs in its own thread with a `JobControl`: `worker` (the holder name, for `save_*` RPCs), `work_dir`,
  `stopping` and `cancelled` events, and `rpc`, `upload`, `download`, `read_secret`. `upload` is refused once
  `cancelled` is set. Handlers are `handler(job, control) -> result` and raise `JobFailure(reason, retry)` for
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

## Layout

| Path | Contents |
|---|---|
| `outreach_worker/settings.py` | Environment settings (`load_settings`), per-kind limits |
| `outreach_worker/auth.py`, `client.py` | Password login and token refresh; `ApiClient`: `rpc`, typed worker RPCs, Storage `upload`/`download` (bucket `crawls`), `read_secret`; PostgREST errors as `LeaseLost`, `Forbidden`, `NotFound`, `Invalid` (22023 only), `Rejected` (anything else), `ContractViolation`, `ApiUnavailable` (`errors.py`) |
| `outreach_worker/ports.py` | `JobApi` (what handlers may call) and `QueueApi` (what the loop calls) |
| `outreach_worker/handlers.py` | `HandlerRegistry`, `JobControl`, `JobFailure`, `JobCancelled` |
| `outreach_worker/loop.py`, `runs.py`, `lease.py`, `heartbeat.py`, `failures.py` | Claiming and shutdown (`Worker`), one job's run and outcome (`JobRun`), lease renewal and local expiry (`LeaseKeeper`), API contact for health, failure texts |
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
