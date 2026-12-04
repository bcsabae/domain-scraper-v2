---
title: "Background jobs and the worker"
sidebar_position: 6
description: "Job kinds, statuses, retries and dead jobs; the jobs view and per-lead job status; running the Python worker in Docker; scheduled pg_cron work; what to do when a job fails."
---

# Background jobs and the worker

:::tip TL;DR
All slow or external work (crawling, enriching, registry lookups, Gmail sending and syncing, file deletion, webhook delivery) is a job in a database queue that the worker, a Python program in Docker, runs. Watch jobs in the `jobs` view and per lead in `campaign_board`.
:::

## When you need this

- **Business owners**: when a lead shows no crawl data, a draft never appeared in Gmail, or an AI field stays empty, look at the lead's jobs to see whether the work is still waiting, running, or failed and why.
- **Integrators**: you run the worker for the client, choose which job kinds it handles, give it the API keys of the providers, and keep an eye on failed and dead jobs.

## How it works

```mermaid
stateDiagram-v2
  [*] --> queued: an API call, an event or a schedule queues it
  queued --> running: worker claims it (lease)
  running --> done: success
  running --> queued: temporary error (retry with backoff) or lease expired
  running --> failed: permanent error (no retry)
  running --> dead: temporary error on the last attempt
  queued --> cancelled: send replaced, unscheduled or already sent
  dead --> [*]
  done --> [*]
  failed --> [*]
```

1. Something queues a job: an API call (`queue_crawl`, `send_now`, ...), a change (an event that has a webhook, a crawl that triggers enrichers), or a schedule.
2. A worker **claims** it. The job becomes `running` and the worker holds a **lease** (default 5 minutes) that it renews while working.
3. The worker saves the result and the job becomes `done`. The database then does the follow-up work: writes fields, records events, re-runs qualification rules, queues the next jobs.
4. On a **temporary** error (a provider down, a timeout, rate limiting) the job goes back to `queued` with a delay: 1, 2, 4, 8 minutes ... (at most 1 hour). After `max_attempts` (5) attempts it becomes `dead` and the event [`job.dead`](events.md) is recorded.
5. On a **permanent** error (a bad configuration, a refused login, a 404) the job becomes `failed` at once, without retries and without a `job.dead` event.
6. If a worker crashes, its lease runs out. Every minute a schedule puts such jobs back in the queue (`last_error` = `lease_expired`; this counts as an attempt). When a worker shuts down cleanly it hands its running jobs back without using up an attempt (they show `last_error` = `worker_shutdown` until they run again).

The same piece of work is never queued twice at once: for example a second `queue_crawl` for a website that already has a waiting or running crawl adds nothing.

### Job kinds

| Kind | What it does | Queued by |
|---|---|---|
| `crawl` | Crawls one website, saves pages, screenshots, signals and facts; records `crawl.finished` | `queue_crawl`; `enroll` (first enrollment of a company never crawled); daily re-crawl schedule |
| `backfill` | Evaluates one new signal over an already stored crawl | `backfill_signal` |
| `enrich` | Runs an AI enricher (Claude or an OpenAI-compatible model), or a Maps search | `run_enricher`; enrichers with trigger `on_create` or `after_crawl`; `maps_search` |
| `registry` | Looks a company up in a company registry (hu: beszamolo) | `run_enricher` for a registry enricher; its triggers |
| `send` | Creates a Gmail draft, or sends an email | `create_gmail_draft`, `send_now`, `schedule_message`, `approve_message` (campaign default), due sequence steps |
| `sync` | Reads new mail of a connected Gmail mailbox, matches replies and sent drafts | every 5 minutes per connected mailbox |
| `purge` | Deletes stored crawl files | erasing a company or deleting crawl runs that have files |
| `webhook` | Delivers one event or manual trigger to a webhook URL | events with a matching [webhook](webhooks.md); `trigger_webhook` |

What each kind does in detail is described where it is configured: [crawling and enrichment](../crawling-enrichment/overview.md), [sending](../outreach/mailboxes-sending.md), [replies](../outreach/replies-follow-ups.md), [webhooks](webhooks.md).

### Statuses

| Status | Meaning |
|---|---|
| `queued` | Waiting. `run_after` says when it may start (a scheduled send, or a retry delay) |
| `running` | A worker holds it until `locked_until` |
| `done` | Finished; `result` holds what the worker reported |
| `failed` | Stopped without retry; `last_error` says why |
| `dead` | Failed on every attempt; `last_error` is the last reason |
| `cancelled` | A waiting `send` job that is no longer needed: the message was rescheduled or unscheduled, marked as sent with `mark_sent`, found already sent by the Gmail sync, or cancelled because a reply stopped the sequence |

## Watch jobs with the API

### The `jobs` view

```http
GET /rest/v1/jobs?status=in.(failed,dead)&order=updated_at.desc&limit=50
Accept-Profile: api_v1
```

```json
{
  "id": "6c7d8e9f-0a1b-4c2d-8e3f-4a5b6c7d8e9f",
  "kind": "enrich",
  "status": "failed",
  "company_id": "7c1e2f40-5a8b-4c3d-9e1f-2a3b4c5d6e7f",
  "presence_id": null,
  "enricher_id": "4d5e6f7a-8b9c-4d0e-9f1a-2b3c4d5e6f70",
  "scrape_profile_id": null,
  "payload": {},
  "result": null,
  "priority": 0,
  "attempts": 1,
  "max_attempts": 5,
  "run_after": "2026-12-04T09:41:13+00:00",
  "locked_until": null,
  "last_error": "provider_not_configured: anthropic_claude",
  "created_at": "2026-12-04T09:41:13+00:00",
  "updated_at": "2026-12-04T09:41:20+00:00"
}
```

| Column | Meaning |
|---|---|
| `kind`, `status` | See the tables above |
| `company_id`, `presence_id`, `enricher_id`, `scrape_profile_id` | What the job is about, when it applies |
| `payload` | The job's input (for example `{ "message_id", "action" }` for `send`) |
| `result` | What the worker reported on success |
| `attempts`, `max_attempts` | Attempts used so far, and the limit (5) |
| `run_after` | Earliest start (scheduled sends, retry delay) |
| `locked_until` | Lease end while running |
| `last_error` | The latest failure reason (kept after a successful retry, so read it together with `status`) |

Useful filters: all jobs of one company (`company_id=eq.<id>`), everything still waiting (`status=eq.queued&order=run_after`), stuck work (`status=eq.running&locked_until=lt.<now>`).

### Per lead: `campaign_board`

The lead list carries a summary of each lead's latest jobs, so a UI can show a status badge per lead without reading the `jobs` view:

```http
GET /rest/v1/campaign_board?campaign_id=eq.5d6e7f80-9a0b-4c1d-8e2f-3a4b5c6d7e8f&select=id,company_name,crawl_status,crawl_error,latest_jobs,latest_enrichments
Accept-Profile: api_v1
```

```json
{
  "id": "e9f8a7b6-c5d4-4e3f-a2b1-0c9d8e7f6a5b",
  "company_name": "Példa Webshop Kft.",
  "crawl_status": "done",
  "crawl_error": null,
  "latest_jobs": {
    "crawl": { "status": "done", "last_error": null, "updated_at": "2026-12-04T09:40:58+00:00" },
    "send": { "status": "queued", "last_error": null, "updated_at": "2026-12-04T10:02:11+00:00" }
  },
  "latest_enrichments": {
    "4d5e6f7a-8b9c-4d0e-9f1a-2b3c4d5e6f70": {
      "name": "Webshop qualifier",
      "kind": "ai_prompt",
      "status": "failed",
      "last_error": "provider_not_configured: anthropic_claude",
      "updated_at": "2026-12-04T09:41:20+00:00"
    },
    "0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e": {
      "name": "Beszámoló registry",
      "kind": "registry",
      "status": "done",
      "last_error": null,
      "updated_at": "2026-12-04T09:41:05+00:00"
    }
  }
}
```

| Column | Meaning |
|---|---|
| `crawl_status`, `crawl_error`, `crawl_finished_at` | The latest crawl result of the company (`done`, `empty`, `failed`), `null` when never crawled |
| `latest_jobs` | Per job kind (all kinds except `enrich` and `registry`), the newest job of the company: `status`, `last_error`, `updated_at` |
| `latest_enrichments` | Per enricher id, the newest `enrich` or `registry` job of the company, with the enricher's `name` and `kind` |

Both are `{}` when the company has no jobs.

## Run the worker

The worker is a Python program with Playwright (Chromium) for crawling, shipped as a Docker image and started with Docker Compose next to the local Supabase stack. It logs in as a special workspace member with the role `worker` and works for that one workspace.

### 1. Create the worker login

```bash
cd v2
scripts/create-worker.sh <workspace_id> worker@example.test
```

`<workspace_id>` is the id of the client's workspace (the `workspaces` view, or the output of the workspace creation script; see [Workspaces and access](../data-model/workspaces-access.md)). The script asks for a password (12 characters or more) and adds the login to the workspace with role `worker`. Use one worker login per workspace.

### 2. Fill in `worker/.env`

```bash
cd v2
cp worker/.env.example worker/.env
```

`WORKER_KINDS` decides which provider settings are mandatory. The smallest working file: crawling, signal backfills, file deletion and webhook delivery, which need no provider keys:

```bash
SUPABASE_URL=http://host.docker.internal:54321
SUPABASE_PUBLISHABLE_KEY=<publishable key from: npx supabase status>
WORKER_EMAIL=worker@example.test
WORKER_PASSWORD=<the password you chose>
WORKSPACE_ID=2f6c1a7e-3b4d-4c5e-9f0a-1b2c3d4e5f6a
WORKER_KINDS=crawl,backfill,purge,webhook
```

A worker for everything (here with the optional local registry service, see below):

```bash
SUPABASE_URL=http://host.docker.internal:54321
SUPABASE_PUBLISHABLE_KEY=<publishable key from: npx supabase status>
WORKER_EMAIL=worker@example.test
WORKER_PASSWORD=<the password you chose>
WORKSPACE_ID=2f6c1a7e-3b4d-4c5e-9f0a-1b2c3d4e5f6a
WORKER_KINDS=crawl,backfill,enrich,registry,send,sync,purge,webhook

WORKER_CONCURRENCY=crawl=2,send=4
WORKER_NAME=
LEASE_SECONDS=300
POLL_SECONDS=5
SHUTDOWN_GRACE_SECONDS=30

BESZAMOLO_URL=http://registry:5000
BESZAMOLO_USER=local
BESZAMOLO_PASSWORD=local
ANTHROPIC_API_KEY=<key>
LLM_BASE_URL=
LLM_API_KEY=
SERPAPI_KEY=<key>
GOOGLE_CLIENT_ID=<client id>
GOOGLE_CLIENT_SECRET=<client secret>
```

| Setting | Meaning | Default |
|---|---|---|
| `SUPABASE_URL` | The API URL as seen from the container. `https` is required unless it is a local name such as `host.docker.internal` | required |
| `SUPABASE_PUBLISHABLE_KEY` | The publishable (anon) key. The service key is refused | required |
| `WORKER_EMAIL`, `WORKER_PASSWORD` | The worker login from step 1 | required |
| `WORKSPACE_ID` | The workspace it works for | required |
| `WORKER_KINDS` | Comma list of job kinds this worker claims. **A kind that no worker claims is never processed.** The example file only has `crawl` | required |
| `WORKER_CONCURRENCY` | Jobs at once per kind, e.g. `crawl=2,send=4`. Every kind named here must also be in `WORKER_KINDS`, or the worker does not start | `crawl` 2, every other kind 4 |
| `WORKER_NAME` | Name of this worker in leases. Must be unique per running worker; leave empty to get `<container id>-<pid>` | empty |
| `LEASE_SECONDS` | Lease length, 30 to 3600; the worker refuses to start with any other value. Renewed every third of the lease | `300` |
| `POLL_SECONDS` | How often an idle worker looks for new jobs | `5` |
| `SHUTDOWN_GRACE_SECONDS` | After a stop signal, how long running jobs may finish before they are handed back; at most 44 | `30` |
| `BESZAMOLO_URL`, `BESZAMOLO_USER`, `BESZAMOLO_PASSWORD` | The Hungarian registry service, for `registry` jobs | none |
| `ANTHROPIC_API_KEY` | For AI enrichers with provider `anthropic_claude` | none |
| `LLM_BASE_URL`, `LLM_API_KEY` | For AI enrichers with provider `openai_compatible_llm` | none |
| `SERPAPI_KEY` | For Maps search enrichers | none |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | The Google OAuth client the mailboxes were connected with, for `send` and `sync` | none |

The worker checks the provider settings against `WORKER_KINDS` and refuses to start (exit 2, the log names what is missing) when a claimed kind cannot work:

| Kind in `WORKER_KINDS` | Needs |
|---|---|
| `send`, `sync` | `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` |
| `enrich` | at least one of: `ANTHROPIC_API_KEY`, the `LLM_BASE_URL` + `LLM_API_KEY` pair, `SERPAPI_KEY` |
| `registry` | all three `BESZAMOLO_*` settings |
| `crawl`, `backfill`, `purge`, `webhook` | nothing extra |

A provider that is only half configured (a URL without a key, for example) also stops the start. When a kind has several providers and only some are configured (for example `enrich` with only `SERPAPI_KEY`), the worker starts, and jobs of the missing provider fail with `provider_not_configured: <provider>` (here: every AI enricher job). Empty values count as unset. Secrets are never written to logs or job errors.

**Optional local registry service.** For `registry` jobs you can run the Hungarian registry service next to the worker:

```bash
cd v2
docker compose -f docker-compose.yml -f docker-compose.registry.yml up -d registry
```

Then set `BESZAMOLO_URL=http://registry:5000`. This local container has no basic auth, so any `BESZAMOLO_USER` and `BESZAMOLO_PASSWORD` values pass (they must still be filled in).

### 3. Start, check, stop

```bash
cd v2
docker compose up -d --build worker
docker inspect --format '{{.State.Health.Status}}' outreach-worker-1
docker compose logs -f worker
docker compose stop worker
```

- **Health**: the container checks itself every 30 seconds and reports `healthy` when the worker is logged in and has talked to the API recently. Inside the container, `GET /health` on port 8080 answers with the login state, running jobs per kind and the last API error (the port is not published).
- **Stopping**: `docker compose stop` sends SIGTERM. The worker stops claiming, lets running jobs finish for `SHUTDOWN_GRACE_SECONDS`, then hands the rest back to the queue (no attempt is used up; a `send` waits 2 minutes before it can be claimed again, so Gmail can show a mail that may already be out). Compose allows 60 seconds for this.
- **Restarts**: the container restarts by itself after a crash or a reboot, but not after `docker compose stop`.
- **More capacity**: raise `WORKER_CONCURRENCY` (and the container's memory and CPU limits with it, the defaults are sized for two crawls at once), or run more containers with `docker compose up -d --scale worker=3` while `WORKER_NAME` is empty.
- **Exit codes**: 2 for invalid settings (the log names the variable), 1 when the login is refused, 3 for an unexpected crash.

## Scheduled work

These run inside the database with pg_cron, without any worker:

| Schedule | Interval | What it does |
|---|---|---|
| `reclaim-expired-jobs` | every minute | Requeues `running` jobs whose lease ran out (no delay; counts as an attempt), or marks them `dead` on the last attempt |
| `queue-gmail-sync` | every 5 minutes | Queues a `sync` job for every connected mailbox, unless one is already waiting or running |
| `schedule-due-steps` | every 5 minutes | For leads in active campaigns whose next step is due: drafts the email (and, with `default_send_mode` `scheduled`, queues the send), or creates a call task. A step that cannot be drafted becomes a to-do task with the reason |
| `emit-due-tasks` | every 5 minutes | Records `task.due` for tasks whose due time passed |
| `queue-due-recrawls` | daily at 03:17 | Queues a crawl (with the default scrape profile) for every website of a non-archived company whose last crawl is older than `recrawl_after_days`, and for every such website that was never crawled |
| `purge-expired-oauth-states` | hourly | Cleans up unfinished Gmail connections |

Re-crawling is off until you set the workspace setting:

```http
POST /rest/v1/rpc/update_workspace_settings
Content-Profile: api_v1
Content-Type: application/json

{ "p_values": { "recrawl_after_days": 30 } }
```

Times are those of the database (UTC on a default Supabase stack). Only company websites (domain presences) are re-crawled.

:::warning
The never-crawled websites count too: the first night after you set `recrawl_after_days`, every non-archived company with a website that was never crawled gets a crawl. After a large import that can be thousands of crawl jobs (and Storage space) at once.
:::

## When a job failed or is dead

There is **no API call to retry a job** that is `failed` or `dead`. Fix the cause first (`last_error` says what it was), then queue the work again with the call that started it. A new job is created; the old one stays in the history.

| Kind | Typical causes | Run it again with |
|---|---|---|
| `crawl` | site down, blocked, `invalid_config: ...` (bad scrape profile) | `queue_crawl` with the company ids |
| `backfill` | `raw_file_not_found` (crawl files deleted) | `backfill_signal` |
| `enrich` (AI) | `provider_not_configured`, `crawl_run_required: <input>`, `claude_refused`, `field_not_writable: <key>` (the enricher's `writes` lacks that field) | `run_enricher` with the enricher id and company ids |
| `enrich` (Maps) | `provider_not_configured: serpapi_maps`, `serpapi_search_failed` | `maps_search` |
| `registry` | `registry_result_empty`, `registry_identifier_missing` (no tax or registration number yet) | `run_enricher` |
| `send` | `mailbox_reauth_required` (reconnect Gmail), `recipient_suppressed` | The message becomes `failed`. Draft the step again with `draft_message` (`p_enrollment_id`, `p_step_id`), then send or approve the new draft |
| `sync` | `mailbox_reauth_required` | Nothing to do after the fix: the next sync is queued within 5 minutes |
| `webhook` | endpoint down, `webhook_blocked_port`, `webhook_request_rejected` | An event delivery cannot be resent. Fix the endpoint for the next events; a manual webhook can be triggered again with `trigger_webhook` |
| `purge` | Storage error | Not possible through the API; the leftover files only take storage space |

Example, re-crawl two companies:

```http
POST /rest/v1/rpc/queue_crawl
Content-Profile: api_v1
Content-Type: application/json

{ "p_company_ids": ["7c1e2f40-5a8b-4c3d-9e1f-2a3b4c5d6e7f", "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d"] }
```

It returns how many crawls were queued (`0` when the companies have no website, or a crawl is already waiting). `run_enricher` (`p_enricher_id`, `p_company_ids`) also returns a count: companies that do not match the enricher's condition, or were enriched within its `refresh_after`, are skipped.

## Good to know

:::tip
Subscribe a webhook to `job.dead` (or watch for it on [Realtime](realtime.md)) to hear about work that gave up. For `failed` jobs there is no event: check `jobs?status=eq.failed` from time to time, or the per-lead badges in `campaign_board`.
:::

:::warning
Every job kind needs a worker that claims it. If crawls run but drafts never reach Gmail, check that `send` is in `WORKER_KINDS` and the Google settings are filled in; if webhooks never arrive, check `webhook`.
:::

:::warning
Two running workers with the same `WORKER_NAME` confuse lease ownership. Give each one its own name or leave it empty.
:::

:::note
The worker runs only locally for now, against the local Supabase stack. It reaches only public internet addresses (crawls on ports 80, 443, 8080, 8443; webhooks on 443 and 8443).
:::

## Related

- [Events](events.md): `job.dead` and `crawl.finished`
- [Webhooks](webhooks.md)
- [Scrape profiles](../crawling-enrichment/scrape-profiles.md), [Enrichers](../crawling-enrichment/enrichers.md), [Signals](../crawling-enrichment/signals.md)
- [Mailboxes and sending](../outreach/mailboxes-sending.md)
- [Workspaces and access](../data-model/workspaces-access.md): the `worker` role
