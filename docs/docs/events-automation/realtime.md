---
title: "Realtime"
sidebar_position: 5
description: "Subscribe to the private broadcast topic workspace:<workspace_id> to receive every event and note of a workspace as it happens."
---

# Realtime

:::tip TL;DR
Every activity of a workspace (the 15 events and notes) is broadcast live on the private Supabase Realtime topic `workspace:<workspace_id>`. Subscribe with a member's login to keep a UI up to date without polling.
:::

## When you need this

- An integrator building a UI wants the lead list, the board or a company page to update by itself when a crawl finishes, a rule moves a lead or a reply arrives.
- A small script wants to react to events without exposing an https endpoint (for server-to-server automation, [webhooks](webhooks.md) are usually the better fit: they are retried, Realtime is not).

## How it works

```mermaid
flowchart LR
  A[Activity recorded] --> B[Broadcast on<br/>workspace:&lt;workspace_id&gt;]
  B --> C[Client 1]
  B --> D[Client 2]
```

- There is **one topic per workspace**: `workspace:` followed by the workspace id, for example `workspace:2f6c1a7e-3b4d-4c5e-9f0a-1b2c3d4e5f6a`.
- The topic is **private**: only logged-in, active members of that workspace with the role owner, member or integration may join it (the worker login cannot). Others are refused when they subscribe.
- Each message is a **broadcast** whose event name is the activity type (`deal.closed`, `crawl.finished`, `note`, ...) and whose payload is the timeline row.
- Tables are not published to Realtime. You get events, never raw table changes, so clients depend only on the `api_v1` contract.

## What arrives

The broadcast event name is the activity `type`. Its payload has the same columns as the [`timeline`](timeline.md) view, except `actor_user_id`:

```json
{
  "id": "3b5f0c2e-8d41-4a9e-b7a2-1f0d9c6e2a71",
  "type": "crawl.finished",
  "payload": {
    "crawl_run_id": "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e",
    "company_id": "7c1e2f40-5a8b-4c3d-9e1f-2a3b4c5d6e7f",
    "presence_id": "8e9f0a1b-2c3d-4e4f-a5b6-c7d8e9f0a1b2",
    "status": "done"
  },
  "company_id": "7c1e2f40-5a8b-4c3d-9e1f-2a3b4c5d6e7f",
  "contact_id": null,
  "enrollment_id": null,
  "deal_id": null,
  "actor_kind": "enricher",
  "created_at": "2026-12-04T09:40:58.902+00:00"
}
```

| Key | Meaning |
|---|---|
| `id` | The activity id; the same row is in the `timeline` view |
| `type` | Event name or `note` (also the broadcast event name) |
| `payload` | The event payload ([Events](events.md)) or `{ "text": ... }` for a note |
| `company_id`, `contact_id`, `enrollment_id`, `deal_id` | Which records it is about; use these to decide which part of the screen to refresh |
| `actor_kind` | `user`, `enricher` (the worker) or `system` (a schedule) |
| `created_at` | When it happened |

## Do it with the API

Realtime runs over a websocket, not over the REST calls used elsewhere in these docs. With supabase-js (or any Supabase client library):

1. Log in as a workspace member (the same login your UI uses for the API) so the client has an access token. If you set the token yourself, pass it to Realtime too (`supabase.realtime.setAuth(accessToken)`).
2. Create a channel named `workspace:<workspace_id>` with the option `config: { private: true }`. Without `private: true` you join a public channel of the same name, which receives nothing.
3. Listen to `broadcast` messages, either all of them (event `*`) or only the names you care about (for example `enrollment.stage_changed` and `message.received`).
4. Subscribe. In the callback, the message's `event` is the activity type and its `payload` is the row shown above.
5. On reconnect, re-read what you show from the API: messages sent while you were disconnected are not replayed.

To fill the screen first and then stay live, load the history from the view and append what arrives:

```http
GET /rest/v1/timeline?company_id=eq.7c1e2f40-5a8b-4c3d-9e1f-2a3b4c5d6e7f&order=created_at.desc&limit=50
Accept-Profile: api_v1
```

## Good to know

:::tip
Treat a message as "something changed for this record" and re-read the record from its view (`campaign_board`, `company_detail`, `deal_board`, ...). This keeps the UI correct even when a message is missed.
:::

:::warning
Realtime has no retries and no history. Use [webhooks](webhooks.md) for anything that must not be missed, and the `timeline` view for history.
:::

:::note
A user who belongs to several workspaces subscribes to each workspace's topic separately. A login removed from the workspace (or deactivated) can no longer join the topic.
:::

## Related

- [The timeline](timeline.md)
- [Events](events.md)
- [Calling the API](../api/calling-the-api.md): logins and access tokens
- [The daily flow of a UI](../api/ui-daily-flow.md)
