---
title: "Events and automation"
sidebar_position: 1
description: "How the timeline, named events, webhooks, Realtime, background jobs, the worker and the scheduled pg_cron tasks fit together."
---

# Events and automation

:::tip TL;DR
Every change is recorded once as an activity on the timeline and passed on to webhooks (signed HTTP calls, e.g. to n8n) and Realtime listeners. Every slow piece of work (crawling, enriching, sending, syncing, delivering webhooks) is a queued job that the worker runs.
:::

## When you need this

- **Business owners** read the [timeline](timeline.md) to see what happened to a lead, and check [background jobs](jobs-worker.md) when a crawl or a send seems stuck.
- **Integrators** connect the CRM to other tools with [webhooks](webhooks.md), keep a UI live with [Realtime](realtime.md), and run and monitor the [worker](jobs-worker.md).

## How the parts fit

There are five parts. They all start from the same place: an **activity**.

| Part | What it is | Where you see it |
|---|---|---|
| Activity | One row per thing that happened: a named event (`deal.closed`, `crawl.finished`, ...) or a note | `timeline` view |
| Event | An activity with one of 15 fixed names and a fixed payload shape. This is the contract you build on | [Events](events.md) |
| Webhook | A rule: "when event X happens (and its payload matches this filter), POST it to this https URL" | `webhooks` view, `save_webhook` |
| Realtime | A private broadcast channel per workspace, `workspace:<workspace_id>`, that carries every activity as it happens | [Realtime](realtime.md) |
| Job | One unit of background work (crawl, enrich, send, webhook delivery, ...), queued in the database with retries | `jobs` view |

```mermaid
flowchart LR
  RPC[API call<br/>move_stage, close_deal, ...] --> ACT[(Activity<br/>timeline)]
  W[Worker finishes a job<br/>crawl, send, sync, ...] --> ACT
  CRON[pg_cron<br/>task.due, dead jobs] --> ACT
  ACT --> RT[Realtime broadcast<br/>workspace:&lt;id&gt;]
  ACT --> F{Webhook for<br/>this event?<br/>Filter matches?}
  F -- yes --> J[(webhook job)]
  J --> WK[Worker]
  WK -->|signed POST| N8N[n8n / your endpoint]
  RT --> UI[Your UI]
```

A typical chain: you call `enroll`. The enrollment is created (`enrollment.created`) and, because the company was never crawled, a `crawl` job is queued. The worker crawls the website and saves the result. That writes the crawled fields (`fields.changed`), records `crawl.finished`, re-runs the qualification rules (maybe `enrollment.stage_changed`) and queues the enrichers that run after a crawl (more jobs). Every one of those activities shows on the timeline and goes to Realtime. Any webhook that listens to one of those events gets its own delivery job.

## Scheduled work (pg_cron)

Some work starts on a clock, not from an API call. These schedules run inside the database with pg_cron:

| Schedule | Runs | What it does |
|---|---|---|
| `reclaim-expired-jobs` | every minute | Puts jobs whose worker stopped renewing the lease back in the queue (or marks them `dead` when they are out of attempts) |
| `emit-due-tasks` | every 5 minutes | Records `task.due` once for each open task whose due time has passed |
| `schedule-due-steps` | every 5 minutes | Moves sequences on: drafts or schedules the next step of enrollments whose `next_action_at` has passed (active campaigns only) |
| `queue-gmail-sync` | every 5 minutes | Queues one `sync` job per connected mailbox (at most one waiting at a time) |
| `queue-due-recrawls` | daily at 03:17 (database time, UTC by default) | Crawls company websites whose last crawl is older than the workspace setting `recrawl_after_days`, and websites never crawled at all (off when the setting is not set) |
| `purge-expired-oauth-states` | hourly, at minute 7 | Housekeeping for the Gmail connect flow |

Details are on the [jobs and worker](jobs-worker.md) page.

:::warning
Turning on `recrawl_after_days` also queues a crawl, at the next 03:17, for every website of a non-archived company that was never crawled. With a large import that can be thousands of crawls at once.
:::

## Pages in this section

- [The timeline](timeline.md): read the history of a company, contact, enrollment or deal, and add notes.
- [Events](events.md): every event name, its payload, and what emits it.
- [Webhooks](webhooks.md): send events (or a manual "send to n8n") to an https endpoint, signed with Standard Webhooks headers.
- [Realtime](realtime.md): subscribe to the live event stream of a workspace.
- [Background jobs and the worker](jobs-worker.md): job kinds, statuses and retries; running the worker in Docker; what to do with a failed job.

:::note
For now the platform runs on a local Supabase stack, and the worker runs in Docker next to it. There is no cloud deploy guide yet.
:::

## Related

- [Core concepts](../concepts.md)
- [Calling the API](../api/calling-the-api.md)
- [Qualification rules](../campaigns/qualification-rules.md): they re-run when crawl, registry or AI data arrives.
- [Crawling and enrichment](../crawling-enrichment/overview.md): what the `crawl`, `enrich` and `registry` jobs do.
- [Outreach](../outreach/overview.md): what the `send` and `sync` jobs do.
