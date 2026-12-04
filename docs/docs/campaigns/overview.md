---
title: "Campaigns and triage"
sidebar_position: 1
description: "The campaign as the unit of work: pipelines and stages, leads, qualification rules that sort them, and deals after outreach."
---

# Campaigns and triage

:::tip TL;DR
A campaign is where the daily work happens: companies go in as leads, rules sort them into Strong / Needs check / Dead as data arrives, you decide on each lead, email the good ones and hand the interested ones to sales as deals.
:::

## What this section covers

Everything you do with leads lives in a **campaign**. There are no separate lists to keep in sync: a campaign has one outreach pipeline, and a lead's stage in that pipeline says where it is (new, strong, qualified, contacted, replied, dead, ...).

| Part | What it is | Page |
|---|---|---|
| Campaign | The unit of work: pipeline, sender, scrape profile, email sequence, rules, settings | [Campaigns](campaigns.md) |
| Pipelines and stages | The ordered stages a lead (outreach) or a deal (sales) moves through; some stages are automatic | [Pipelines and stages](pipelines-stages.md) |
| Enrollment (lead) | One company or contact in one campaign, at one stage, with an optional outcome reason | [Enrollments (leads)](enrollments.md) |
| Qualification rules | Per-campaign conditions that put a lead into a stage, re-run when crawl, registry or AI data arrives | [Qualification rules and triage](qualification-rules.md) |
| Deals | The sales pipeline after outreach: value, stage, won or lost | [Deals](deals.md) |

## What a campaign ties together

```mermaid
flowchart TB
  C[Campaign]
  C --> P[Outreach pipeline<br/>stages]
  C --> S[Sender identity<br/>Gmail mailbox]
  C --> SP[Scrape profile<br/>optional]
  C --> Q[Qualification rules]
  C --> SQ[Sequence steps<br/>templates + delays]
  C --> M[default_send_mode]
  C --> ST[Settings JSON<br/>stage moves, send delay]
  C --> E[Enrollments = leads]
  E --> D[Deals<br/>sales pipeline]
```

- The **pipeline** gives the stages a lead can be in. See [Pipelines and stages](pipelines-stages.md).
- The **sender identity** is the Gmail address the emails go out from. See [Mailboxes and sending](../outreach/mailboxes-sending.md).
- The **scrape profile** controls how the sites of new leads are crawled (the workspace default when not set). See [Scrape profiles](../crawling-enrichment/scrape-profiles.md).
- The **sequence steps** say which email templates go out and after how many days. See [Templates and sequences](../outreach/templates-sequences.md).
- The **qualification rules** sort leads into stages automatically. See [Qualification rules and triage](qualification-rules.md).
- The **settings** move leads to a stage when an email is sent, a reply arrives or a deal is created, and set a send delay. See [Campaigns](campaigns.md).

## The daily flow

```mermaid
flowchart LR
  F[Find<br/>Maps search, form, API] --> T[Triage<br/>rules sort leads]
  T --> R[Lead review<br/>Qualify / Disqualify / Alternative]
  R --> O[Outreach<br/>drafts, send, follow-ups]
  O --> D[Deals<br/>sales pipeline]
```

1. **Find.** Companies enter a campaign from a Maps search, the public website form or an API import (see [Lead sources](../lead-sources/overview.md)), or you enroll known companies with [`enroll`](enrollments.md). A new lead starts in the first stage, and its website is crawled if it never was.
2. **Triage.** As crawl, registry and AI results arrive, the campaign's [qualification rules](qualification-rules.md) keep re-sorting the lead into the automatic stages (in the hu-webshop pack: Strong, Needs check, Dead). Nobody clicks anything here.
3. **Lead review.** You work through the triaged leads top-down on the [`campaign_board`](enrollments.md) view, fix the data that matters, pick the contact, and decide: move the lead to Qualified, Disqualified (with a reason) or Alternative services with [`move_stage`](enrollments.md). From then on rules leave it alone.
4. **Outreach.** For each qualified lead you create the first email with `draft_message` (nothing drafts the first email by itself). Follow-ups are drafted automatically when they are due. See [Templates and sequences](../outreach/templates-sequences.md). You approve the drafts as Gmail drafts, send now or schedule. Sending, replies and follow-ups move the lead and are tracked by themselves. See [Outreach](../outreach/overview.md).
5. **Deals.** A lead that wants to talk becomes a [deal](deals.md) in the sales pipeline, where it moves to won or lost.

A UI would show steps 2 and 3 as the triage list and the lead-review screen; both read the same `campaign_board` view. Which views and RPCs each step needs is listed in [The daily flow in the API](../api/ui-daily-flow.md).

## Related

- [Concepts](../concepts.md)
- [Companies and contacts](../data-model/companies-contacts.md)
- [Do-not-contact list](../data-model/do-not-contact.md)
- [The hu-webshop pack](../packs/hu-webshop.md): a complete outreach and sales pipeline to start from
- [Jobs and the worker](../events-automation/jobs-worker.md)
