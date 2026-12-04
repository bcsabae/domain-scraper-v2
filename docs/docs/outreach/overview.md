---
title: "Outreach"
sidebar_position: 1
description: "From a qualified lead to a sent email and a reply: drafts, review, sending through Gmail, reply tracking and follow-ups."
---

# Outreach

:::tip TL;DR
Outreach turns a qualified lead into an email: a draft is filled from a template, you review and approve it, it goes out through your Gmail mailbox, and a reply stops the sequence. Read this page for the whole flow, then the pages below for each part.
:::

## When you need this

Once your campaign has leads in a stage you want to contact (for example `qualified`), you need four things in place: a connected Gmail mailbox with a sender identity, at least one template, a sequence on the campaign, and a send mode. Business owners use this area every day (review drafts, approve, read replies); integrators set it up once per client.

## How it works

```mermaid
flowchart LR
  A[Qualified lead] --> B[draft_message<br/>template + lead data]
  B --> C{Review}
  C -->|approve_message| D{Campaign<br/>default_send_mode}
  C -->|create_gmail_draft| E[Gmail draft]
  C -->|send_now / schedule_message| F[Scheduled send]
  D -->|draft_only| E
  D -->|scheduled| F
  E -->|you send it in Gmail| G[Sent]
  F -->|worker sends| G
  G --> H[Gmail sync<br/>every 5 min]
  H -->|reply found| I[Sequence stops<br/>stage_on_reply]
  G -->|no reply after N days| J[Follow-up step<br/>draft or call task]
  J --> C
```

1. **Draft.** `draft_message` takes the lead's next email step, fills the active version of its template with the company, contact and sender data, and stores a message with status `draft`. An empty placeholder or a do-not-contact recipient refuses the draft. See [Templates and sequences](templates-sequences.md).
2. **Review and approve.** You read the drafts (`inbox` view, `status=eq.draft`). For each one you pick how it leaves: `approve_message` (does what the campaign's `default_send_mode` says), `create_gmail_draft`, `send_now` or `schedule_message`. See [Mailboxes and sending](mailboxes-sending.md).
3. **Send.** The background worker (Python, runs in Docker) talks to Gmail: it either puts a draft into your Gmail Drafts folder or sends the mail itself. Every send carries our own Message-ID, so a retry never sends twice. Mail you send by hand outside the system can be recorded with `mark_sent`.
4. **Sync and replies.** Every 5 minutes each connected mailbox is synced. Gmail drafts you sent from Gmail are recognised and marked `sent`; replies from your leads are stored, the sequence stops and the lead moves to the campaign's reply stage. See [Replies and follow-ups](replies-follow-ups.md).
5. **Follow-ups.** When a message is sent, the next step is due after its `delay_days`. Every 5 minutes due steps become new drafts (or call tasks), and the loop starts again at step 2.

## Message statuses and delivery

Every email, outgoing or incoming, is a message. Its `status` says where it is; its `delivery` says how it is meant to leave.

```mermaid
stateDiagram-v2
  [*] --> draft: draft_message
  draft --> approved: approve (draft_only) / create_gmail_draft
  draft --> scheduled: approve (scheduled) / send_now / schedule_message
  approved --> scheduled: send_now / schedule_message
  scheduled --> approved: unschedule_message / create_gmail_draft
  approved --> sent: sent from Gmail (sync) / mark_sent
  scheduled --> sent: worker sent it / mark_sent
  draft --> sent: mark_sent
  draft --> cancelled: reply arrived
  approved --> cancelled: reply arrived
  scheduled --> cancelled: reply arrived
  approved --> failed: send job failed
  scheduled --> failed: send job failed
```

| Status | Meaning |
|---|---|
| `draft` | Filled from a template, waiting for your review. |
| `approved` | Reviewed. With `delivery = gmail_draft` it sits (or is being put) in your Gmail Drafts folder, waiting for you to send it there. |
| `scheduled` | The worker will send it at `scheduled_at` (`send_now` schedules it for now). |
| `sent` | Out. `sent_at` is the contacted date; the next sequence step is timed from it. |
| `received` | An incoming message (a reply); `direction` is `in`. |
| `failed` | The send job gave up (mailbox not connected, token revoked, recipient added to do-not-contact, ...). |
| `cancelled` | Was still pending when the lead replied, so it will never go out. |

| `delivery` | Meaning |
|---|---|
| `null` | Not decided yet (a fresh draft, or unscheduled again). |
| `gmail_draft` | It becomes a Gmail draft; you press Send in Gmail. A UI would show it as "draft in Gmail" or "sent by you". |
| `app_send` | The worker sends it through the Gmail API. A UI would show it as "scheduled" or "sent automatically". |

## Do it with the API

The outreach queue is one view, `inbox`, filtered by status:

```http
GET /rest/v1/inbox?campaign_id=eq.<campaign id>&status=eq.draft&order=created_at
Accept-Profile: api_v1
```

```json
[
  {
    "id": "5b0e2f1c-8a43-4c1e-9d7a-2f6c1b9e7d10",
    "enrollment_id": "0d9b7f1e-3c2a-4b8e-a1f4-6e2d9c8b7a65",
    "campaign_id": "a3c1e5f7-2b4d-4e6f-8a1c-3e5d7f9b1c2a",
    "company_id": "c7e2a9d4-1f3b-4c5e-8d7a-9b1c3e5f7a2d",
    "company_name": "Példa Webáruház Kft.",
    "contact_id": "e1f3a5c7-9b2d-4e6f-a8c1-d3e5f7a9b1c3",
    "contact_name": "Kiss Anna",
    "sender_identity_id": "9f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a",
    "sender_email": "anna@agency.example",
    "step_id": "2a4c6e8f-1b3d-4f5a-9c7e-1a3c5e7f9b2d",
    "template_id": "7d9f1b3c-5e7a-4c2e-8f1a-3b5d7f9a1c3e",
    "direction": "out",
    "delivery": null,
    "status": "draft",
    "to_email": "anna@peldawebaruhaz.example",
    "subject": "Kérdés a Példa webshopról",
    "body": "Kedves Anna!\n\nMegnéztem a Példa webshopját (Shoprenter) ...\n\nAnna",
    "thread_id": null,
    "scheduled_at": null,
    "approved_at": null,
    "sent_at": null,
    "created_at": "2026-12-04T09:12:44.512Z",
    "updated_at": "2026-12-04T09:12:44.512Z"
  }
]
```

Useful filters on the same view: `status=eq.scheduled` (going out soon), `status=eq.approved&delivery=eq.gmail_draft` (waiting in Gmail), `direction=eq.in&order=created_at.desc` (replies to read), `status=eq.failed` (needs attention). Auth headers are explained in [Calling the API](../api/calling-the-api.md).

## Good to know

:::note
There is deliberately no UI yet: every step above is an API call. The first email of a lead is never sent by itself; you draft it (`draft_message`) when you decide the lead is worth contacting. Only follow-ups are drafted automatically.
:::

:::warning
Connecting Gmail is a manual owner step (a Google OAuth app plus one consent per mailbox), and the platform runs on local Supabase only for now. Plan for this before the first campaign. See [Mailboxes and sending](mailboxes-sending.md).
:::

## Pages in this section

- [Templates and sequences](templates-sequences.md): email texts with placeholders and versions, the steps of a campaign, drafting.
- [Mailboxes and sending](mailboxes-sending.md): connecting Gmail, sender identities and signatures, approve / Gmail draft / send now / schedule, how sending stays safe.
- [Replies and follow-ups](replies-follow-ups.md): Gmail sync, reply matching, stopping the sequence, due follow-ups and call tasks.

## Related

- [Campaigns](../campaigns/campaigns.md): `default_send_mode` and the stage settings `stage_on_sent`, `stage_on_reply`.
- [Enrollments](../campaigns/enrollments.md): the lead a message belongs to.
- [Do-not-contact](../data-model/do-not-contact.md): suppressions are checked at draft time and again at send time.
- [Events](../events-automation/events.md): `message.drafted`, `message.sent`, `message.received`.
- [Jobs and worker](../events-automation/jobs-worker.md): the `send` and `sync` jobs.
