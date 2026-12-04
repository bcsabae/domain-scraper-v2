---
title: "Replies and follow-ups"
sidebar_position: 4
description: "How the Gmail sync finds sent drafts and replies, how a reply stops the sequence, and how due follow-up steps become drafts or call tasks."
---

# Replies and follow-ups

:::tip TL;DR
Every 5 minutes each connected Gmail mailbox is synced: drafts you sent from Gmail are marked sent, and replies from your leads are stored, stop the lead's sequence and move it to the reply stage. Also every 5 minutes, follow-up steps that are due become drafts (or call tasks) for you to review.
:::

## When you need this

After the first emails are out. Nothing here needs to be started by hand, as long as the worker is running and claims the `send` and `sync` job kinds (`WORKER_KINDS`, see [Jobs and worker](../events-automation/jobs-worker.md)): the schedules run in the database (pg_cron) and the worker does the Gmail work. You read the results (replies in the `inbox` view, tasks in `my_tasks`) and act on them.

## How it works

```mermaid
flowchart TB
  subgraph Every 5 minutes
    Q[Schedule queue-gmail-sync<br/>one sync job per connected mailbox]
    S[Schedule schedule-due-steps<br/>follow-ups that are due]
  end
  Q --> W[Worker reads new Gmail mail]
  W -->|our draft was sent| SENT[Message sent<br/>next step timed]
  W -->|reply from a lead| R[Message received]
  R --> STOP[Sequence stops<br/>pending mail cancelled<br/>stage_on_reply]
  SENT -->|delay_days later| S
  S -->|email step| D[New draft<br/>or scheduled send]
  S -->|call step| T[Call task]
  S -->|blocked| TODO[To-do task with the reason]
```

### Gmail sync

- **When:** the database schedule `queue-gmail-sync` runs every 5 minutes and queues one `sync` job per connected mailbox (a mailbox with a stored token). A mailbox never has two syncs queued at once.
- **What is read:** the first sync reads the last 14 days. After that the worker reads only what changed since the last sync (Gmail history). If Gmail's history is too old, it falls back to the last 14 days again. The sync position moves only when a sync job finished, so a failed sync is simply repeated.
- **What is looked at:** mail sent by one of the mailbox's sender identities, and mail to them (To or Cc) from someone else. Drafts, spam and trash are skipped.
- **What is stored:** not the whole mailbox. The worker first sends only the headers; the database answers which mails are relevant, and only those are downloaded. A mail is relevant when it is in a thread of ours, or comes from or goes to a known contact. Of those:
  - **Incoming mail** is stored as a message with `direction = in`, `status = received` (plain-text body; HTML is converted when there is no text part) when it belongs to a lead, comes from a known contact, or is in one of our threads. Newsletters and mail from strangers are never stored. The same Gmail message is stored only once.
  - **Outgoing mail** is used only to recognise our own messages: a Gmail draft we created that you sent from Gmail (matched by its draft id, our Message-ID, or its thread and recipient, so it is found even if you edited it) becomes `sent`. Other mail you write in Gmail is not stored.

### Reply matching

An incoming mail belongs to a lead when:

1. it is in the same Gmail thread as one of our outgoing messages, or answers it (`In-Reply-To` is our message's Message-ID); otherwise
2. the sender's address is the recipient of our most recent outgoing message from the same sender identity.

"Outgoing message" here means any status, not only sent ones: an unsent `draft`, a `cancelled` or a `failed` message counts too. So if a contact writes to you while their first email is still an unsent draft, that mail is matched as a reply: the sequence stops and the draft is cancelled.

When a reply matches a lead:

- a `message.received` event is recorded,
- the sequence stops: no further follow-ups are scheduled, and every pending outgoing message of that lead (`draft`, `approved`, `scheduled`) becomes `cancelled` and its queued send is cancelled,
- the lead moves to the campaign's `stage_on_reply` stage (only forward, only from an open stage).

A reply from a known contact that matches no lead is still stored and shown (with `message.received`), but changes no lead. Once a lead has any reply, its sequence never resumes by itself: every remaining step must be drafted by hand with `draft_message`.

### Follow-ups

When a message is sent, the next step of the sequence is timed: the lead's `next_action_at` becomes `sent_at + delay_days` of the next step. The schedule `schedule-due-steps` runs every 5 minutes and, for each due lead of an **active**, not archived campaign:

1. skips the lead if it is no longer in an open stage (moved to a won or lost stage) or has replied;
2. takes the next step after the lead's current one;
3. acts on it:

| Step | What happens |
|---|---|
| `email`, campaign `draft_only` | A new draft appears in the `inbox` view for review, exactly as if you had called `draft_message`. |
| `email`, campaign `scheduled` | The draft is approved and scheduled by itself (now + `send_delay_minutes`); the worker sends it. |
| `call` | A task of kind `call` is created, due now, owned by the lead's owner. The lead's current step moves to the call step. |
| `email` that cannot be drafted | A task of kind `todo` is created, with the error code in its `notes`: `empty_placeholder`, `no_recipient`, `recipient_suppressed` or `no_active_template` (any other error text likewise). The notes hold only the code, not the details (for `empty_placeholder`, not which fields are missing): call `draft_message` for that step to see them. |

Each due step is acted on once. Leads of a paused campaign wait; they are handled when the campaign is active again. Leads of an archived campaign are skipped.

## Configure it

Nothing to configure for the schedules (every 5 minutes, fixed). What shapes this behaviour:

```json
{
  "default_send_mode": "draft_only",
  "settings": {
    "stage_on_sent": "contacted",
    "stage_on_reply": "replied",
    "send_delay_minutes": 30
  }
}
```

| Key (on the campaign) | Effect here |
|---|---|
| `default_send_mode` | `draft_only`: follow-ups wait in the review queue as drafts. `scheduled`: follow-ups go out by themselves. |
| `settings.stage_on_reply` | Stage a lead moves to when its reply is matched. |
| `settings.stage_on_sent` | Stage a lead moves to when a message is sent (also when the sync sees a Gmail draft sent). |
| `settings.send_delay_minutes` | Wait before an automatically scheduled follow-up goes out. |
| `delay_days` (on each step) | Days after the previous sent message before this step is due. See [Templates and sequences](templates-sequences.md). |

:::warning
`update_campaign` replaces the whole `settings` object: send all keys together, or the ones you leave out (for example `stage_on_reply`) are wiped. Unknown keys give `invalid_campaign_settings`; a stage key that is not in the campaign's pipeline gives `unknown_campaign_stage`.
:::

## Do it with the API

### Read replies

```http
GET /rest/v1/inbox?direction=eq.in&order=created_at.desc
Accept-Profile: api_v1
```

```json
[
  {
    "id": "8c1e3a5c-7e9b-4d2f-a4c6-e8a1c3e5b7d9",
    "enrollment_id": "0d9b7f1e-3c2a-4b8e-a1f4-6e2d9c8b7a65",
    "campaign_id": "a3c1e5f7-2b4d-4e6f-8a1c-3e5d7f9b1c2a",
    "company_id": "c7e2a9d4-1f3b-4c5e-8d7a-9b1c3e5f7a2d",
    "company_name": "Példa Webáruház Kft.",
    "contact_id": "e1f3a5c7-9b2d-4e6f-a8c1-d3e5f7a9b1c3",
    "contact_name": "Kiss Anna",
    "sender_identity_id": "9f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a",
    "sender_email": "anna@agency.example",
    "step_id": null,
    "template_id": null,
    "direction": "in",
    "delivery": null,
    "status": "received",
    "to_email": "anna@agency.example",
    "subject": "Re: Kérdés a Példa webshopról",
    "body": "Szia Anna, jövő kedden 10-kor jó lenne. Anna",
    "thread_id": "18c4f2a9b7e1d305",
    "scheduled_at": null,
    "approved_at": null,
    "sent_at": "2026-12-05T08:41:12Z",
    "created_at": "2026-12-05T08:45:03Z",
    "updated_at": "2026-12-05T08:45:03Z"
  }
]
```

For an incoming message, `sent_at` is when the reply was received. A lead's whole conversation is in `enrollment_detail` (its `messages` list) and on the [timeline](../events-automation/timeline.md).

### Work through tasks

Open tasks (call steps, blocked follow-ups, tasks you created yourself):

```http
GET /rest/v1/my_tasks?order=due_at
Accept-Profile: api_v1
```

```json
[
  {
    "id": "6a8c1e3b-5d7f-4a9c-b1e3-5c7a9e1b3d5f",
    "kind": "todo",
    "due_at": "2026-12-11T09:05:00Z",
    "notes": "empty_placeholder",
    "owner_id": "2f4a6c8e-1b3d-4f5a-8c7e-9a1b3c5d7e9f",
    "is_mine": true,
    "company_id": "c7e2a9d4-1f3b-4c5e-8d7a-9b1c3e5f7a2d",
    "company_name": "Példa Webáruház Kft.",
    "contact_id": null,
    "contact_name": null,
    "enrollment_id": "0d9b7f1e-3c2a-4b8e-a1f4-6e2d9c8b7a65",
    "deal_id": null,
    "step_id": "4e6a8c1e-3f5b-4d7a-9e1c-5b7d9f1a3c5e",
    "created_at": "2026-12-11T09:05:00Z"
  }
]
```

`my_tasks` lists every open task of the workspace; `is_mine` marks yours (follow-up tasks get the lead's owner, and no owner when the lead has none, so do not filter on `is_mine` alone). Tasks made by the follow-up engine carry the lead (`enrollment_id`, plus its company) and the `step_id` they came from.

Mark one done:

```http
POST /rest/v1/rpc/complete_task
Content-Profile: api_v1
Content-Type: application/json

{ "p_id": "6a8c1e3b-5d7f-4a9c-b1e3-5c7a9e1b3d5f" }
```

Error: `task_not_found`. Completing a task twice is harmless. When a task is due, a `task.due` event is emitted (checked every 5 minutes), which you can send to a webhook.

To fix a blocked follow-up (a `todo` with `empty_placeholder`, for example): call `draft_message` for that step once to read the error details (the missing field names), fill the missing fields, then draft the step again and complete the task:

```http
POST /rest/v1/rpc/draft_message
Content-Profile: api_v1
Content-Type: application/json

{ "p_enrollment_id": "0d9b7f1e-3c2a-4b8e-a1f4-6e2d9c8b7a65", "p_step_id": "4e6a8c1e-3f5b-4d7a-9e1c-5b7d9f1a3c5e" }
```

### React to replies elsewhere

`message.received` is a named event: subscribe a webhook or listen on Realtime to notify yourself (Slack, n8n, ...). Its payload:

```json
{
  "message_id": "8c1e3a5c-7e9b-4d2f-a4c6-e8a1c3e5b7d9",
  "enrollment_id": "0d9b7f1e-3c2a-4b8e-a1f4-6e2d9c8b7a65",
  "sender_identity_id": "9f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a",
  "thread_id": "18c4f2a9b7e1d305"
}
```

| Key | Meaning |
|---|---|
| `message_id` | The stored incoming message; read it in `inbox` (`id=eq.<message_id>`). |
| `enrollment_id` | The lead the reply was matched to; `null` when it came from a known contact but matched no lead. |
| `sender_identity_id` | The sender identity (your address) that received it. |
| `thread_id` | The Gmail thread id. |
 See [Events](../events-automation/events.md) and [Webhooks](../events-automation/webhooks.md).

## Good to know

:::warning
After a `call` step, the steps that follow it are not timed by themselves: nothing is sent, so no new `sent_at` starts the next delay, and completing the call task does not continue the sequence. When you are done with the call, draft the next email yourself with `draft_message` (without `p_step_id` it takes the next email step after the call).
:::

:::warning
Any matched incoming mail counts as a reply: an out-of-office answer or a bounce that lands in the same thread also stops the sequence and moves the lead to `stage_on_reply`. Check new replies and move the lead back with `move_stage` if needed; the follow-ups do not restart on their own, so draft the next one with `draft_message`.
:::

:::warning
When a reply cancels a message that already sits in your Gmail Drafts (`delivery = gmail_draft`), only our record is cancelled; the Gmail draft stays in Gmail. Delete it there so you do not send it by mistake: if you send it anyway, the sync does not record it (it is not matched to a cancelled message), so the lead's history will not show it.
:::

:::note
Follow-ups are sent as new emails, not as replies in the first email's Gmail thread. Give them their own real subject; avoid a fake `Re:`, since the mail is not actually a reply and some recipients find that misleading.
:::

:::note
A reply is seen within about 5 minutes of reaching Gmail (the sync interval), plus the worker's polling time. The worker must be running for syncs and sends to happen; if it was stopped, it catches up from the last sync position when it starts again.
:::

## Related

- [Mailboxes and sending](mailboxes-sending.md): connecting the mailbox the sync reads.
- [Templates and sequences](templates-sequences.md): steps and delays.
- [Enrollments](../campaigns/enrollments.md): stages and `move_stage`.
- [Jobs and worker](../events-automation/jobs-worker.md): the `sync` job and its retries.
- [Timeline](../events-automation/timeline.md): every message on the lead's history.
