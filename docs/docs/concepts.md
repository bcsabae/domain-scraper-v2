---
title: "Concepts"
sidebar_position: 3
description: "Every idea of the Outreach CRM in one paragraph, with a link to the page that explains it."
---

# Concepts

:::tip TL;DR
One paragraph per idea, in the order you meet them when you set the platform up. Read it once; each paragraph links to the page with the details, the JSON and the API calls.
:::

```mermaid
flowchart TB
  W[Workspace] --> CO[Companies and contacts]
  W --> CFG[Configuration<br/>fields, pipelines, profiles,<br/>signals, enrichers, templates]
  CO --> EN[Enrollment = lead<br/>company in a campaign, at a stage]
  CA[Campaign] --> EN
  CFG --> CA
  EN --> M[Messages, tasks]
  EN --> DL[Deal]
  JOB[Jobs and the worker] -. crawl, enrich, send, sync .-> CO
  ACT[Timeline and events] -. webhooks, Realtime .-> OUT[Your automations]
```

## The data

**Workspace.** One tenant: a business, or one client of an integrator. Every row belongs to exactly one workspace, and nobody sees another workspace's data. People and programs log in and are members with a role: `owner` (everything, including secrets and settings), `member` (daily work), `integration` (scripts and n8n), or `worker` (the background worker only). See [Workspaces, members and access](./data-model/workspaces-access.md).

**Companies and contacts.** Companies are the organisations you might sell to, each with presences (website, Maps listing, social profiles). Adding a company that already exists (same tax or registration number, or the same website) finds the existing one instead of making a duplicate. Contacts are deliberately sparse: the crawler finds many emails and phone numbers, but a contact exists only when you pick one. See [Companies and contacts](./data-model/companies-contacts.md).

**Fields and facts.** Besides a few core columns, the data you keep about a company or contact is made of fields you define (brand name, greeting name, has webshop, revenue, ...). Every value is a fact with a source: `manual`, `derived`, `registry`, `ai`, `crawl` or `form`. The value you see is the winner: manual beats derived, which beats registry, then AI, then crawl and form (equal; the newer one wins). So the crawler never overwrites what you typed, and a registry number beats a number guessed from a web page. See [Fields and facts](./data-model/fields-facts.md).

**Do-not-contact.** An email address, a phone number or a whole domain on the suppression list is never drafted to or sent to again, in any campaign: drafting, approving, sending and follow-ups all check it. See [Do-not-contact list](./data-model/do-not-contact.md).

## Campaigns and leads

**Campaign.** The unit of outreach work, for example "Building-material webshops, Q1". It ties together a pipeline, a sender identity, a scrape profile, its email templates and follow-up sequence, its qualification rules, a default send mode and a settings object. See [Campaigns](./campaigns/campaigns.md).

**Pipeline and stages.** A pipeline is an ordered list of stages, either for outreach (new → strong / needs check / dead → qualified → contacted → ...) or for sales (deal stages). A stage can be automatic: rules keep re-sorting leads there. Other stages are your decisions and rules never touch them. See [Pipelines and stages](./campaigns/pipelines-stages.md).

**Enrollment (lead).** A company, and once picked its contact, in one campaign, at one stage, with an optional outcome reason ("no pages / blocked", "not a webshop"). The same company can be a lead in several campaigns; the API tells you when it was already contacted elsewhere. See [Enrollments](./campaigns/enrollments.md).

**Qualification rules and triage.** A campaign's rules are condition JSON mapped to a stage, checked in order, first match wins. They run when a lead is enrolled and again whenever crawl, registry or AI results arrive, so the lead list sorts itself while the worker runs. Rules can read every field plus `crawl_status` (done, empty, failed, or no crawl yet). See [Qualification rules and triage](./campaigns/qualification-rules.md).

**Deals.** When a lead is interested, it becomes a deal in a sales pipeline with a value, moved through sales stages and closed as won or lost. See [Deals](./campaigns/deals.md).

## Getting companies in

**Lead sources.** Three doors: a Google Maps search straight into a campaign, the contact form on your own website (a public endpoint with a workspace key), and the API for imports and your own tools. See [Lead sources](./lead-sources/overview.md).

## Crawling and enrichment

**Scrape profile.** The JSON that tells the crawler how to visit a site: how many pages and how deep, which paths to prefer, which contact emails to ignore, which checks to run, which pages to screenshot, and which extracted values to save as facts. The workspace default profile is layered with a campaign's own profile. See [Scrape profiles](./crawling-enrichment/scrape-profiles.md).

**Signal.** A cheap text check on the crawled pages ("the HTML contains `fbq('`") that fills a yes/no field such as `has_fb_pixel`. A new signal can be backfilled across the pages already stored, and a signal can mark a site as failed (a block page, for example). See [Signals](./crawling-enrichment/signals.md).

**Enricher.** A configured piece of background work that adds data to a company: a registry lookup (company numbers, revenue, CEO), an AI prompt (judge the lead, find the brand name, read the screenshots) or a Maps search. Each has triggers, optional conditions and a `writes` list of the only fields it may fill. AI enrichers run on Claude (`anthropic_claude`) or any OpenAI-compatible endpoint. See [Enrichers](./crawling-enrichment/enrichers.md).

## Outreach

**Templates and sequences.** Email texts with placeholders such as `{{greeting_name}}`, versioned so every message remembers which version it came from. A sequence lists the steps of a campaign (first email, follow-ups after N days, or a task such as a call). A placeholder that would be empty blocks the draft instead of sending a gap. See [Templates and sequences](./outreach/templates-sequences.md).

**Sending.** Gmail mailboxes, connected once by the owner, and sender identities (address, display name, signature). Each message can become a Gmail draft, be sent now or be scheduled; the campaign's `default_send_mode` decides what approving a draft does. See [Mailboxes and sending](./outreach/mailboxes-sending.md).

**Replies and follow-ups.** The worker syncs each mailbox regularly, recognises replies to your messages and stops that lead's sequence. Due follow-ups become drafts (or tasks) for you to review. See [Replies and follow-ups](./outreach/replies-follow-ups.md).

## Automation

**Timeline and events.** Every change is an activity on the timeline of its company, contact, lead or deal. Named events (`company.created`, `enrollment.stage_changed`, `message.received`, ...) also go out as signed webhooks to your automations and as Realtime messages to open screens. See [Events and automation](./events-automation/overview.md).

**Jobs and the worker.** All background work (crawls, enrichment, sending, mailbox sync, webhook deliveries) is a queued job with retries. The worker, a Python program running in Docker, claims and runs the jobs. Failures are visible per lead and per job, never silent. See [Background jobs and the worker](./events-automation/jobs-worker.md).

## Setup and extension

**Packs.** A ready-made configuration for a niche (fields, signals, scrape profile, enrichers, pipelines), installed into a workspace in one step. `hu-webshop`, for Hungarian webshops, is the example. See [Packs](./packs/overview.md).

**The API.** Read views and RPC functions in the `api_v1` schema; nothing else is exposed, and clients never write tables directly. See [Building on the API](./api/overview.md).
