---
title: "Introduction"
sidebar_position: 1
description: "What the Outreach CRM does, who it is for, and how this documentation is organised."
slug: /
---

# Introduction

:::tip TL;DR
The Outreach CRM finds companies, crawls and enriches their websites, sorts them into leads with your rules, and runs the email outreach and the deals that follow. You run it through an API; this site explains what each part means, which JSON configures it, and which calls operate it.
:::

## What it does

The platform covers one workflow from start to end:

```mermaid
flowchart LR
  F[Find<br/>Maps, website form, API] --> C[Crawl and enrich<br/>website, registry, AI]
  C --> T[Triage<br/>rules sort leads]
  T --> R[Lead review<br/>qualify, pick a contact]
  R --> O[Outreach<br/>drafts, sending, replies]
  O --> D[Deals<br/>sales pipeline]
```

1. **Find.** Companies come in from a Google Maps search, from the contact form on your own website, or from your own scripts. Each one is checked against the companies you already know.
2. **Crawl and enrich.** A background worker visits each website, collects contacts, checks the pages for signals (has a webshop cart, uses a tracking pixel, ...), takes screenshots, looks the company up in a business registry and can ask an AI model to judge it.
3. **Triage.** Your qualification rules sort every lead of a campaign into stages such as Strong, Needs check or Dead, and keep re-sorting them as new data arrives.
4. **Lead review.** You decide: qualify, disqualify or offer alternative services, and pick the contact person.
5. **Outreach.** Drafts are filled from your versioned email templates, reviewed, and then created as Gmail drafts, sent at once or scheduled. Replies are matched automatically and stop the follow-up sequence.
6. **Deals.** Interested leads move to a sales pipeline with a value.

Every change lands on a timeline and can be sent to your own automations (n8n, Make, your code) as a signed webhook or a Realtime message.

## Who it is for

- **Business owners** who do their own B2B outreach (an agency, a consultant, a service business) and want one place for finding, qualifying and contacting leads instead of lists, spreadsheets and copy-paste.
- **Integrators** who set the platform up for a client: configure it for the client's niche, connect their mailboxes, and build or connect the screens and automations the client uses.

## No built-in UI, on purpose

The product is the data model, the rules, the background worker and the API. There is no bundled user interface: every operation is a call to a read view or an RPC function in the `api_v1` schema of a Supabase (Postgres) database. You build the screens you need, use a low-code tool, or call the API from scripts and n8n. [Building on the API](./api/overview.md) explains the calls and lists which ones each step of the daily work needs.

## How the parts fit

| Part | What it is | Read |
|---|---|---|
| Data model | Workspaces, companies, contacts, fields with their sources, do-not-contact | [Data model](./data-model/overview.md) |
| Campaigns and triage | Campaigns, pipelines and stages, leads, qualification rules, deals | [Campaigns](./campaigns/overview.md) |
| Lead sources | Maps search, website form, API import | [Lead sources](./lead-sources/overview.md) |
| Crawling and enrichment | Scrape profiles, signals, registry and AI enrichers | [Crawling and enrichment](./crawling-enrichment/overview.md) |
| Outreach | Templates and sequences, mailboxes and sending, replies and follow-ups | [Outreach](./outreach/overview.md) |
| Events and automation | Timeline, events, webhooks, Realtime, background jobs and the worker | [Events and automation](./events-automation/overview.md) |
| Packs | Ready-made configuration for a niche (`hu-webshop`) | [Packs](./packs/overview.md) |

## Where to start

1. [Concepts](./concepts.md): one paragraph per idea, five minutes.
2. [Quickstart](./quickstart.md): from an empty setup to the first leads in a campaign.
3. [Tutorial](./tutorial.md): one campaign end to end, from finding companies to a deal.

## Current limits

Stated plainly, so you can plan around them:

- **Local Supabase only.** The platform runs on a local Supabase stack (Docker). There is no cloud deployment guide yet.
- **Manual owner steps.** Connecting a Gmail mailbox (a Google OAuth app plus a consent click) and importing existing data are done by the owner by hand, through the API or scripts.
- **Not in v1:** LinkedIn as a channel, and inviting more users to a workspace (logins are created with scripts; there is no invite flow).
- **Gmail only** for sending and reply tracking.
