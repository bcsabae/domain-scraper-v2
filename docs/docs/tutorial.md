---
title: "Tutorial: one campaign end to end"
sidebar_position: 4
description: "Follow one campaign from a Maps search through crawling, triage, lead review, a sent email and a reply to a deal, call by call."
---

# Tutorial: one campaign end to end

:::tip TL;DR
One campaign, start to finish: find companies, let the worker crawl and enrich them, let rules triage them, review and qualify one lead, draft and send the first email, see the reply arrive, and turn the lead into a deal. Every step is one or two API calls, with links to the pages that explain them.
:::

## Before you start

Do the [Quickstart](./quickstart.md) first. You then have a workspace with the `hu-webshop` pack, a running worker, a sender identity, a Maps enricher, and a campaign with triage rules into which one Maps search has run. This tutorial continues with that campaign. The examples use these ids; replace them with yours:

| Thing | Example id |
|---|---|
| Campaign | `5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6` |
| The lead (enrollment) | `e1f2a3b4-c5d6-4e7f-8a9b-0c1d2e3f4a5b` |
| Its company | `0b6f3d2a-8c41-4e7b-9f10-2a3b4c5d6e7f` |

All calls need the headers from [Calling the API](./api/calling-the-api.md); the examples show only the profile header.

```mermaid
flowchart LR
  A[1 Find] --> B[2 Crawl and enrich] --> C[3 Triage] --> D[4 Lead review]
  D --> E[5 Templates and sequence] --> F[6 Connect Gmail] --> G[7 Draft and send]
  G --> H[8 Reply] --> I[9 Deal]
```

## 1. Find: companies into the campaign

The Quickstart ran one search. Run another one for a second town:

```http
POST /rest/v1/rpc/maps_search
Content-Profile: api_v1
Content-Type: application/json

{ "p_query": "építőanyag webáruház", "p_location": "Szombathely, Hungary", "p_campaign_id": "5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6" }
```

Companies you already know (same website, Maps place, or tax or registration number) are reused, not duplicated; new ones are created. Each is enrolled into the campaign at the first stage (`new`), and a crawl is queued for every company that was never crawled. Other ways in: the [website form](./lead-sources/website-form.md) and [API import](./lead-sources/api-import.md).

## 2. Crawl and enrich: the worker does it

Nothing to call. For each website the worker:

1. crawls up to the profile's page limit, classifies pages (home, contact, imprint, product), collects emails and phones, takes screenshots, and runs the 17 signals and the pack's checks ([Scrape profiles](./crawling-enrichment/scrape-profiles.md), [Signals](./crawling-enrichment/signals.md));
2. saves tax number, registration number, legal name and webshop engine as `crawl` facts;
3. after a successful crawl, starts the enrichers whose trigger is `after_crawl`: the registry lookup (legal name, CEO, revenue, employees) and the AI qualifier (`is_serious`, `has_webshop`, `profile`) ([Enrichers](./crawling-enrichment/enrichers.md)).

Each result re-runs the campaign's rules for that lead. Follow the work per lead on the board, or all jobs in the [jobs view](./events-automation/jobs-worker.md):

```http
GET /rest/v1/jobs?status=in.(queued,running,failed,dead)&select=kind,status,attempts,last_error,company_id&order=updated_at.desc
Accept-Profile: api_v1
```

## 3. Triage: the rules sort the list

Read the strong leads first:

```http
GET /rest/v1/campaign_board?campaign_id=eq.5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6&stage_key=eq.strong&select=id,company_id,company_name,domain,company_attributes,crawl_status,latest_enrichments
Accept-Profile: api_v1
```

```json
[
  {
    "id": "e1f2a3b4-c5d6-4e7f-8a9b-0c1d2e3f4a5b",
    "company_id": "0b6f3d2a-8c41-4e7b-9f10-2a3b4c5d6e7f",
    "company_name": "Example Shop Kft.",
    "domain": "example-shop.hu",
    "company_attributes": {
      "tax_no": "12345676-2-42", "reg_no": "01-09-123456", "webshop_engine": "shoprenter",
      "has_webshop_cart": true, "is_serious": true, "has_webshop": true,
      "profile": "residential building material webshop", "revenue": 1250000000, "ceo_name": "Kovács Béla"
    },
    "crawl_status": "done",
    "latest_enrichments": {
      "c2d4…": { "name": "Hungarian company registry (beszamolo)", "kind": "registry", "status": "done", "last_error": null },
      "d3e5…": { "name": "Lead qualifier", "kind": "ai_prompt", "status": "done", "last_error": null }
    }
  }
]
```

`needs_check` holds leads with missing or contradictory data; `dead` holds sites with no pages or a block page. Leads keep moving between these automatic stages as new data arrives, until you decide. Rules and stages: [Qualification rules and triage](./campaigns/qualification-rules.md).

## 4. Lead review: decide and pick the contact

Open everything about the company in one read:

```http
GET /rest/v1/company_detail?id=eq.0b6f3d2a-8c41-4e7b-9f10-2a3b4c5d6e7f
Accept-Profile: api_v1
Accept: application/vnd.pgrst.object+json
```

The contacts the crawler found are in the latest crawl's `extracts` (`contacts` for named or own-domain emails, `generic_contacts` for the rest, `hu.phones`):

```http
GET /rest/v1/crawl_runs?company_id=eq.0b6f3d2a-8c41-4e7b-9f10-2a3b4c5d6e7f&status=eq.done&select=extracts,screenshots&order=created_at.desc&limit=1
Accept-Profile: api_v1
```

Correct or complete the data the email will use. Manual values beat every other source, so the next crawl never overwrites them ([Fields and facts](./data-model/fields-facts.md)):

```http
POST /rest/v1/rpc/set_fields
Content-Profile: api_v1
Content-Type: application/json

{
  "p_entity": "company",
  "p_id": "0b6f3d2a-8c41-4e7b-9f10-2a3b4c5d6e7f",
  "p_values": { "brand_name": "Example Shop", "greeting_name": "Kovács Béla" },
  "p_source": "manual"
}
```

Pick the contact. Only now does a contact record exist, and it becomes the company's primary contact ([Companies and contacts](./data-model/companies-contacts.md)):

```http
POST /rest/v1/rpc/pick_contact
Content-Profile: api_v1
Content-Type: application/json

{
  "p_company_id": "0b6f3d2a-8c41-4e7b-9f10-2a3b4c5d6e7f",
  "p_email": "bela@example-shop.hu",
  "p_name": "Kovács Béla",
  "p_source_url": "https://example-shop.hu/kapcsolat"
}
```

Then decide. Qualified, Disqualified and Alternative services are your stages: rules never move a lead out of them.

```http
POST /rest/v1/rpc/move_stage
Content-Profile: api_v1
Content-Type: application/json

{ "p_enrollment_id": "e1f2a3b4-c5d6-4e7f-8a9b-0c1d2e3f4a5b", "p_stage_key": "qualified" }
```

To turn a lead down, use `disqualified` with a reason, for example `"p_reason": "not a webshop"`. More: [Enrollments](./campaigns/enrollments.md).

## 5. Templates, sequence and campaign settings

Templates are your own texts; the pack has none. Save the first email and a follow-up. Every `{{placeholder}}` must have a value for the lead, or drafting stops with `empty_placeholder` instead of sending a gap:

```http
POST /rest/v1/rpc/save_template
Content-Profile: api_v1
Content-Type: application/json

{
  "p_values": {
    "key": "first-touch",
    "subject": "{{brand_name}}: rendelések az ERP-be, kézi munka nélkül",
    "body": "Kedves {{greeting_name}}!\n\nLáttam a {{brand_name}} webshopját. ...\n\nÜdvözlettel,\n{{sender_name}}"
  }
}
```

```http
POST /rest/v1/rpc/save_template
Content-Profile: api_v1
Content-Type: application/json

{
  "p_values": {
    "key": "follow-up",
    "subject": "{{brand_name}}: még egy gondolat",
    "body": "Kedves {{greeting_name}}!\n\nCsak rákérdeznék az előző levelemre. Van értelme beszélnünk?\n\n{{sender_name}}"
  }
}
```

Each call returns the new template version's id, which is active at once. `brand_name` and `greeting_name` are never filled automatically by the pack: that is why you set them in step 4. `{{sender_name}}` comes from the sender identity's `display_name`. Put them into the campaign's sequence, the follow-up five days after the first email:

```http
POST /rest/v1/rpc/save_sequence_steps
Content-Profile: api_v1
Content-Type: application/json

{
  "p_campaign_id": "5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6",
  "p_steps": [
    { "channel": "email", "template_id": "<first-touch id>" },
    { "channel": "email", "delay_days": 5, "template_id": "<follow-up id>" }
  ]
}
```

Let the campaign move leads forward by itself when an email is sent, a reply arrives or a deal is made:

```http
POST /rest/v1/rpc/update_campaign
Content-Profile: api_v1
Content-Type: application/json

{
  "p_id": "5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6",
  "p_values": { "settings": { "stage_on_sent": "contacted", "stage_on_reply": "replied", "stage_on_deal": "handed_to_sales" } }
}
```

More: [Templates and sequences](./outreach/templates-sequences.md), [Campaigns](./campaigns/campaigns.md).

## 6. Connect Gmail (once, by the owner)

This is a manual owner step: create a Google OAuth client, give its id and secret to the `gmail-oauth-callback` function and to the worker (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`), call `start_mailbox_connect` for the mail account, open Google's consent page with the returned `state`, and approve. Then add `send,sync` to the worker's `WORKER_KINDS` and restart it. Step by step: [Mailboxes and sending](./outreach/mailboxes-sending.md).

Do one test send to an address outside your organisation before the first campaign mail, and check that it shows as `sent` once and arrives once.

Check the connection:

```http
GET /rest/v1/sender_identities?select=email,display_name,connected
Accept-Profile: api_v1
```

## 7. Draft, review and send

Draft the first step for the qualified lead:

```http
POST /rest/v1/rpc/draft_message
Content-Profile: api_v1
Content-Type: application/json

{ "p_enrollment_id": "e1f2a3b4-c5d6-4e7f-8a9b-0c1d2e3f4a5b" }
```

It returns the message id, or refuses with `empty_placeholder` and the missing names (fix them with `set_fields` and try again), or refuses because the address is on the [do-not-contact list](./data-model/do-not-contact.md). Read the drafts waiting for review:

```http
GET /rest/v1/inbox?campaign_id=eq.5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6&status=eq.draft&select=id,company_name,to_email,subject,body
Accept-Profile: api_v1
```

:::warning
`draft_message` does not check the follow-up delay, the stage or replies. Call it once per lead for the first email; the follow-ups are drafted by the schedule when they are due. A script that drafts "everyone" twice drafts the follow-ups early.
:::

Then choose per message:

| Call | What happens |
|---|---|
| `approve_message` | Does the campaign's `default_send_mode`: `draft_only` creates a Gmail draft, `scheduled` schedules the send |
| `create_gmail_draft` | A draft in the sender's Gmail; you can still edit the text there and send it yourself |
| `send_now` | The worker sends it at once |
| `schedule_message` | Sent at the time you give |

```http
POST /rest/v1/rpc/approve_message
Content-Profile: api_v1
Content-Type: application/json

{ "p_message_id": "<message id>" }
```

With `draft_only`, the draft appears in Gmail; when you send it from there, the next mailbox sync recognises it and records it as sent. Either way the lead moves to `contacted` (`stage_on_sent`) and the follow-up is due five days later. More: [Mailboxes and sending](./outreach/mailboxes-sending.md).

## 8. The reply arrives

The worker syncs each connected mailbox every few minutes. A reply from the contact is matched to the lead, stored as an incoming message, emits `message.received`, stops the sequence (no follow-up is drafted) and moves the lead to `replied` (`stage_on_reply`):

```http
GET /rest/v1/inbox?enrollment_id=eq.e1f2a3b4-c5d6-4e7f-8a9b-0c1d2e3f4a5b&direction=eq.in&select=subject,body,created_at
Accept-Profile: api_v1
```

Had there been no reply, the follow-up would have appeared as a new draft for review after five days. To react in your own tools (a Slack ping, a CRM sync), subscribe a [webhook](./events-automation/webhooks.md) to `message.received`. More: [Replies and follow-ups](./outreach/replies-follow-ups.md).

## 9. Hand over to sales: the deal

The contact wants an offer. Create the deal:

```http
POST /rest/v1/rpc/create_deal
Content-Profile: api_v1
Content-Type: application/json

{
  "p_enrollment_id": "e1f2a3b4-c5d6-4e7f-8a9b-0c1d2e3f4a5b",
  "p_company_id": null,
  "p_values": { "contact_id": "<contact_id from campaign_board>", "value": 4800000, "currency": "HUF", "expected_close": "2027-02-28" }
}
```

Pass `contact_id` (the lead's `contact_id` from `campaign_board`): a lead found by Maps has no contact of its own, so without it the deal has no contact. The deal starts in the sales pipeline's first stage (`proposal`) and the lead moves to `handed_to_sales` (`stage_on_deal`). Move it on and close it:

```http
POST /rest/v1/rpc/move_deal
Content-Profile: api_v1
Content-Type: application/json

{ "p_deal_id": "<deal id>", "p_stage_key": "negotiation" }
```

```http
POST /rest/v1/rpc/close_deal
Content-Profile: api_v1
Content-Type: application/json

{ "p_deal_id": "<deal id>", "p_won": true, "p_reason": "signed the integration project" }
```

The `deal_board` view shows all deals by stage, with their values. More: [Deals](./campaigns/deals.md).

## What you did, and what to look at next

Every step above left an activity on the company's [timeline](./events-automation/timeline.md), so the whole story of this lead is one read away. From here:

- Tune triage: add rules or signals for your market ([Qualification rules and triage](./campaigns/qualification-rules.md), [Signals](./crawling-enrichment/signals.md)).
- Change what the AI judges, or let it read the screenshots ([AI enrichers](./crawling-enrichment/ai-enrichers.md)).
- Build the screens for this flow: [Building a UI: views and RPCs per step](./api/ui-daily-flow.md).
- Set the platform up for a different niche: [Writing your own pack](./packs/writing-a-pack.md).
