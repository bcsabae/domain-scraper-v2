---
title: "Crawling and enrichment"
sidebar_position: 1
description: "How a company's website is crawled, turned into fields, enriched from registries, AI and Maps, and how that re-sorts your leads."
---

# Crawling and enrichment

:::tip TL;DR
When a company joins a campaign, the worker crawls its website, turns what it finds into fields (signals, checks, facts), then registry, AI and Maps enrichers add more. Every new piece of data re-runs the campaign's qualification rules, so leads sort themselves.
:::

## When you need this

- **Business owners** set this up once (usually by installing a pack such as [hu-webshop](../packs/hu-webshop.md)) and then just watch leads land in the right stage.
- **Integrators** tune it per client: which pages to crawl, which technologies to detect, which registry or AI model to ask, and which fields each step may write.

Everything here is configuration JSON saved through `api_v1` RPCs, and background work done by the worker (a Python service running in Docker). There is no UI; a UI would read the same views described on these pages.

## How it works

```mermaid
flowchart TD
  A["Company added<br/>(enroll, Maps search, form, API)"] --> B["Crawl job queued<br/>(scrape profile)"]
  B --> C["Worker crawls the website<br/>pages + screenshots to Storage"]
  C --> D{"Crawl status"}
  D -- "done" --> E["Signals, checks, facts<br/>written as crawl facts"]
  D -- "empty / failed" --> R["Qualification rules re-run<br/>(can read crawl_status)"]
  E --> F["after_crawl enrichers queued<br/>(if their condition holds)"]
  F --> G["Registry lookup<br/>(hu_beszamolo)"]
  F --> H["AI prompt<br/>(anthropic_claude or openai_compatible_llm)"]
  G --> I["Fields written<br/>(registry facts)"]
  H --> J["Fields written<br/>(AI facts)"]
  E --> R
  I --> R
  J --> R
  I -. "new data may satisfy<br/>another enricher's condition" .-> F
  J -.-> F
  R --> S["Lead moves to an automatic stage<br/>(Strong / Needs check / Dead)"]
```

1. **A company enters a campaign.** Enrolling a company that has never been crawled queues one crawl per website (domain presence), using the campaign's scrape profile or the workspace default. You can also queue crawls yourself with `queue_crawl`, and turn on periodic recrawls.
2. **The worker crawls the site** following the [scrape profile](scrape-profiles.md): which pages, how deep, which browser, which checks to run and which screenshots to take. The raw pages and screenshots go to Supabase Storage (bucket `crawls`); the summary becomes a row in the `crawl_runs` view with status `done`, `empty` or `failed`.
3. **A `done` crawl writes fields.** [Signals](signals.md) fill boolean fields (has a cart, has Google Tag Manager, ...); the profile's `facts` map copies check results into fields (tax number, registration number, legal name, webshop engine). All of them are facts with source `crawl` (see [fields and facts](../data-model/fields-facts.md)).
4. **Enrichers run.** Every enabled [enricher](enrichers.md) with trigger `after_crawl` whose condition now holds is queued (normally once per crawl, see step 6): a [registry lookup](registry-lookup.md), an [AI prompt](ai-enrichers.md), or both. Their results are written as `registry` and `ai` facts, which outrank crawl facts.
5. **Rules re-sort the lead.** After the crawl (whatever its status) and after each enricher result, the campaign's [qualification rules](../campaigns/qualification-rules.md) run again for leads in the first stage or in an automatic stage. A rule can read every field plus the computed `crawl_status`.
6. **Chaining.** Data written by one enricher can satisfy another enricher's condition; that enricher is then queued too. An enricher that is queued, running or done since the latest crawl is not queued again; one that **failed** is queued again (and paid again) on each later data event of the same crawl.

The [Maps enricher](maps-enricher.md) is the odd one out: it does not enrich an existing company, it finds new ones (`maps_search`) and can enroll them into a campaign, which starts the chain above.

## What runs where

| Step | Configured with | Started by | Job kind | Result you read |
|---|---|---|---|---|
| Crawl | [`save_scrape_profile`](scrape-profiles.md) | enroll, `queue_crawl`, recrawl schedule | `crawl` | `crawl_runs`, `campaign_board.crawl_status` |
| Signals | [`save_signal`](signals.md) | every crawl; `backfill_signal` for old crawls | `crawl`, `backfill` | boolean company fields |
| Registry | [`save_enricher`](registry-lookup.md) (`kind: registry`) | trigger or `run_enricher` | `registry` | `campaign_board.latest_enrichments`, fields |
| AI | [`save_enricher`](ai-enrichers.md) (`kind: ai_prompt`) | trigger or `run_enricher` | `enrich` | `campaign_board.latest_enrichments`, fields |
| Maps | [`save_enricher`](maps-enricher.md) (`kind: maps`) | `maps_search` | `enrich` | new companies, enrollments |

Every job is a row in the `jobs` view and is retried with backoff when it fails for a temporary reason; see [jobs and the worker](../events-automation/jobs-worker.md). Each finished crawl also records a `crawl.finished` activity on the company's timeline (see [events](../events-automation/events.md)).

## Good to know

:::tip
Installing the [hu-webshop pack](../packs/hu-webshop.md) gives you a complete, working configuration of everything in this section (17 signals, a default scrape profile, a registry enricher and an AI qualifier). Read it next to these pages.
:::

:::warning
The worker only processes the job kinds listed in its `WORKER_KINDS` setting (for example `crawl,backfill,registry,enrich,purge`). A kind nobody claims stays `queued` forever. A worker that claims `registry` or `enrich` refuses to start unless at least one provider of that kind has all its keys (a provider with only some of its keys also stops the start). When one provider of a kind is configured and another is not, jobs of the missing one fail with `provider_not_configured: <provider>`.
:::

## Set it up from zero

1. **Fields**: `define_field` for every custom field that facts, AI or registry will write (see [fields and facts](../data-model/fields-facts.md)).
2. **Signals**: `save_signal` for each text check (it creates its boolean field). See [Signals](signals.md).
3. **Scrape profile**: `save_scrape_profile`; the first one becomes the workspace default. See [Scrape profiles](scrape-profiles.md).
4. **Enrichers**: `save_enricher` for registry, AI and Maps. See [Enrichers](enrichers.md).
5. **Worker**: in the worker's `.env`, set `WORKER_KINDS` (e.g. `crawl,backfill,registry,enrich,purge`) and the provider keys (`ANTHROPIC_API_KEY`, `LLM_BASE_URL` + `LLM_API_KEY`, `SERPAPI_KEY`, `BESZAMOLO_*`), then start it (see [jobs and the worker](../events-automation/jobs-worker.md)).
6. **Start work**: `enroll` companies into a campaign (crawls are queued for never-crawled companies) or call `queue_crawl`.
7. **Watch**: read `campaign_board` (`crawl_status`, `latest_jobs`, `latest_enrichments`, `stage_key`).

The [hu-webshop pack](../packs/hu-webshop.md) does steps 1–4 for you.

:::note
For now the platform runs on a local Supabase stack only; there is no cloud deploy guide yet.
:::

## Pages in this section

- [Scrape profiles](scrape-profiles.md): what to crawl and how; crawl statuses, recrawls, stored files.
- [Signals](signals.md): cheap text checks that fill boolean fields and can mark a site as blocked.
- [Enrichers](enrichers.md): the common model of registry, AI and Maps enrichers (triggers, conditions, `writes`).
- [Registry lookup](registry-lookup.md): the Hungarian company registry (`hu_beszamolo`).
- [AI enrichers](ai-enrichers.md): prompts to Claude or any OpenAI-compatible model, with crawl text and screenshots.
- [Maps enricher](maps-enricher.md): Google Maps search through SerpAPI that creates companies.

## Related

- [Fields and facts](../data-model/fields-facts.md)
- [Qualification rules](../campaigns/qualification-rules.md)
- [Jobs and the worker](../events-automation/jobs-worker.md)
- [Calling the API](../api/calling-the-api.md)
