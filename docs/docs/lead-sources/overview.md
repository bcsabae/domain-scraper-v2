---
title: "Lead sources"
sidebar_position: 1
description: "The three ways companies get into the CRM (Maps search, the website form, API upserts) and what happens to them afterwards."
---

# Lead sources

:::tip TL;DR
Companies enter the CRM in three ways: a Maps search, the public website form, or your own API calls. All three find existing companies before creating new ones, can drop the company into a campaign, and from there the crawl and the qualification rules take over.
:::

## When you need this

Every campaign starts with a list of companies. As a business owner you mostly use a Maps search ("webshops in Budapest") and the form on your own website. As an integrator you also push companies in from another system or a spreadsheet through the API.

| Source | You use it for | Who calls it | Company `source` label | Page |
|---|---|---|---|---|
| Maps search | Finding new local businesses by keyword and place | Any workspace member, through the `maps_search` RPC | `maps search` | [Maps search](maps-search.md) |
| Website form | Inbound leads from your own site | Anyone on the internet who has your form, through the `ingest` edge function | `website form` | [Website form](website-form.md) |
| API import | Your own lists, another CRM, a spreadsheet | You or your integration, through `upsert_company` and friends | whatever you send (e.g. `import`) | [Importing through the API](api-import.md) |

## How it works

The three sources differ in how they *find* companies, but share what happens next:

```mermaid
flowchart TD
  M[Maps search<br/>maps_search] --> D{Known company?<br/>tax no, reg no,<br/>website, Maps place}
  F[Website form<br/>ingest edge function] --> DF{Known company?<br/>website, else the company<br/>of the contact's e-mail}
  A[API<br/>upsert_company] --> D
  DF -- yes --> U
  DF -- no --> N
  D -- yes --> U[Reuse it, add the new values]
  D -- no --> N[Create it<br/>on_create enrichers run]
  U --> E{Campaign given?}
  N --> E
  E -- no --> S[Company stays in the CRM<br/>no crawl yet]
  E -- yes --> L[Enrolled: lead in the first stage<br/>rules sort it right away]
  L --> C{Website crawled before?}
  C -- no --> Q[Crawl job queued<br/>with the campaign's scrape profile]
  C -- yes --> R[Nothing to queue]
  Q --> R2[Crawl, registry and AI data arrive<br/>rules re-sort the lead]
```

### 1. Dedup: known companies are reused

Before a company is created, Maps search and API imports look for one that already exists in the workspace, in this order:

1. the same tax number (and country, when given),
2. the same registration number (and country, when given),
3. any of the same presences: the same website domain (`www.`, paths and query strings are ignored), the same Google Maps place, the same Facebook page, and so on.

The website form sends no tax or registration number, so it matches only by website or, without a website, by the company of the contact with the same e-mail (see [Website form](website-form.md)).

If one matches, that company is reused and the new values are added to it as [facts](../data-model/fields-facts.md). How the new values compete with what is already there depends on the source: the website form only fills empty values, Maps values count as low-priority `crawl` facts, and API values count as whatever source you pass (default `manual`, the strongest). Details are on each page.

### 2. Enrollment into a campaign

A Maps search can name a campaign, the website form uses the workspace setting `ingest_campaign_id`, and after an API import you call `enroll` yourself. Enrolling makes the company a lead in the campaign's first stage (see [Enrollments](../campaigns/enrollments.md)). A company is only ever enrolled once per campaign; enrolling it again does nothing.

### 3. Crawl queued automatically

When a company is enrolled and none of its websites has been crawled yet, a crawl job is queued right away for each of its website domains, using the campaign's [scrape profile](../crawling-enrichment/scrape-profiles.md) (or the workspace default). Companies without a website domain are not crawled. Companies that are *not* enrolled anywhere are not crawled either; queue a crawl yourself with `queue_crawl` if you want one.

Separately, every newly created company starts the [enrichers](../crawling-enrichment/enrichers.md) whose trigger is `on_create` (for example a registry lookup), whether or not it is enrolled.

### 4. Rules sort the lead

The campaign's [qualification rules](../campaigns/qualification-rules.md) are applied the moment the lead is enrolled, and again whenever crawl, registry or AI data arrives. That is how a lead found by Maps search ends up in "qualified" or "no webshop" without anybody touching it.

## Good to know

:::tip
Use the company `source` to see where companies came from: `GET /rest/v1/companies?source=eq.maps%20search` with `Accept-Profile: api_v1`. Leads carry their own `source` too (the `source` column of `campaign_board`).
:::

:::warning
Importing your existing customer data from another tool is a manual owner step in v1: there is no import screen or file upload, you loop over the API calls described in [Importing through the API](api-import.md). LinkedIn is not a lead source in v1.
:::

## Related

- [Maps search](maps-search.md)
- [Website form](website-form.md)
- [Importing through the API](api-import.md)
- [Companies and contacts](../data-model/companies-contacts.md)
- [Enrollments](../campaigns/enrollments.md)
- [Jobs and the worker](../events-automation/jobs-worker.md)
