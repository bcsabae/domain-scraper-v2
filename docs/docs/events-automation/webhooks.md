---
title: "Webhooks"
sidebar_position: 4
description: "Send events, or a manual 'send to n8n' call, to an https endpoint, signed with Standard Webhooks headers, with retries."
---

# Webhooks

:::tip TL;DR
A webhook POSTs an event's payload to your https URL (n8n, Make, your own server) whenever that event happens and its payload passes your filter. Create it with `save_webhook`, sign it with a secret from `store_secret`, and verify the `webhook-signature` header on the receiving side.
:::

## When you need this

- You want something to happen elsewhere when something happens in the CRM: post to Slack when a reply arrives, create an invoice draft when a deal is won, push qualified leads into another tool.
- You want a "send to n8n" action on a company or lead that a person triggers by hand (a `manual` webhook).

## Quick start: your first signed webhook

1. **Store a secret** (owner login): `store_secret` with `p_kind` `webhook`, a key name such as `n8n` and a `whsec_` value ([The signing secret](#the-signing-secret)). Write down the key name and the returned reference: the `webhooks` view later shows only `has_secret`, never which secret a webhook uses.
2. **Create the webhook** with `save_webhook`: the event, your https URL, an optional filter, and `secret_ref` = the reference from step 1 ([Do it with the API](#do-it-with-the-api)).
3. **Make it fire**: do the thing the event stands for once (for example `move_stage` on a test lead). Or create a second webhook with `"event": "manual"` and call `trigger_webhook` for a company ([Manual "send to n8n"](#manual-send-to-n8n)).
4. **Check the delivery** (a worker that claims `webhook` must be running):

```http
GET /rest/v1/jobs?kind=eq.webhook&order=created_at.desc&limit=5
Accept-Profile: api_v1
```

`done` with `result` `{"status": 200}` means your endpoint accepted it. No job at all means the event or filter did not match; `failed` or a `last_error` tells you why ([Delivery rules and retries](#delivery-rules-and-retries)).

## How it works

```mermaid
sequenceDiagram
  participant API as API call / job
  participant DB as Database
  participant W as Worker
  participant R as Your endpoint
  API->>DB: change (e.g. move_stage)
  DB->>DB: record event, check webhooks for this event + filter
  DB->>DB: queue one webhook job per matching webhook
  W->>DB: claim job
  W->>R: POST body + webhook-id, webhook-timestamp, webhook-signature
  R-->>W: 2xx
  W->>DB: job done
```

1. When an [event](events.md) is recorded, every webhook of the workspace with that `event` is checked. If its `filter` matches the event payload (or the filter is empty), one `webhook` delivery job is queued.
2. The [worker](jobs-worker.md) claims the job and POSTs the body as compact JSON to the URL, with the Standard Webhooks headers.
3. A 2xx answer completes the job. Temporary failures are retried with backoff; permanent ones fail the job at once.

A `manual` webhook is never fired by events. It fires only when you call `trigger_webhook` for a company, contact, lead or deal.

:::warning
Deliveries need a running worker that claims the `webhook` kind (`WORKER_KINDS` includes `webhook`). Without it, deliveries wait in the queue as `queued`.
:::

## Configure it

### The webhook

```json
{
  "event": "enrollment.stage_changed",
  "url": "https://n8n.example.com/webhook/crm-stage",
  "filter": { "field": "to_stage_key", "op": "in", "value": ["strong", "qualified"] },
  "secret_ref": "2f6c1a7e-3b4d-4c5e-9f0a-1b2c3d4e5f6a:webhook:n8n"
}
```

| Key | Meaning | Default |
|---|---|---|
| `id` | Pass it to update an existing webhook; leave it out to create one | new webhook |
| `event` | One of the 15 [event names](events.md), or `manual` | required |
| `url` | Where to POST. `https://` with a public host name; IP addresses and internal names are refused | required |
| `filter` | A condition over the event payload; `{}` sends every event of that name | `{}` |
| `secret_ref` | Reference of a signing secret stored with `store_secret`. Without it, deliveries are not signed | none |
| `options` | Stored with the webhook, not used by deliveries yet | `{}` |

When you update, keys you leave out keep their value. Send `"secret_ref": null` to remove the secret.

### The filter

The filter uses the same condition format as [qualification rules](../campaigns/qualification-rules.md), applied to the event payload (the `data` of the delivery). A condition is `{ "field", "op", "value" }`, or a group `{ "all": [...] }`, `{ "any": [...] }`, `{ "not": {...} }`.

| `op` | Matches when the payload key ... |
|---|---|
| `eq`, `neq` | equals / does not equal `value` |
| `in` | is one of the `value` array |
| `exists`, `missing` | is set (not null) / is null or absent |
| `gt`, `gte`, `lt`, `lte` | compares to `value` (same JSON type only) |
| `contains` | contains `value`: a case-insensitive substring for text, JSON containment for objects and arrays |

`field` is a top-level key of the payload. To react to one changed field, use `contains` on `changes`:

```json
{
  "event": "fields.changed",
  "url": "https://n8n.example.com/webhook/webshop-found",
  "filter": {
    "all": [
      { "field": "entity", "op": "eq", "value": "company" },
      { "field": "changes", "op": "contains", "value": { "has_webshop": { "to": true } } }
    ]
  }
}
```

A won deal only:

```json
{
  "event": "deal.closed",
  "url": "https://n8n.example.com/webhook/deal-won",
  "filter": { "field": "won", "op": "eq", "value": true }
}
```

:::warning
`save_webhook` does not check the filter. A filter with a typo (a wrong key, a wrong op) simply never matches, and nothing is delivered. Test a new webhook by triggering its event once and checking the `jobs` view for a `webhook` job.
:::

### The signing secret

Only the workspace owner stores secrets. Use a Standard Webhooks secret: `whsec_` followed by base64 of random bytes (for example `echo "whsec_$(openssl rand -base64 32)"`). Any other string also works and is then used as-is (its UTF-8 bytes) as the HMAC key, but then the Standard Webhooks libraries cannot verify it (they always base64-decode the secret); you have to compute the HMAC yourself.

```http
POST /rest/v1/rpc/store_secret
Content-Profile: api_v1
Content-Type: application/json

{ "p_kind": "webhook", "p_key": "n8n", "p_value": "whsec_AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA=" }
```

It returns the reference to put in `secret_ref`, `"<workspace_id>:webhook:n8n"`. `save_webhook` checks only that a reference starts with your workspace's `<workspace_id>:webhook:` prefix, not that the secret exists: a typo in the key name is accepted, and every delivery then fails with `secret_unavailable: webhook`. Storing again under the same key replaces the value (every webhook using that reference signs with the new value from then on). The value is kept in Supabase Vault and is never shown again; only the worker can read it, to sign.

| Error | Meaning |
|---|---|
| `forbidden` | Only the owner stores secrets |
| `invalid_secret_kind` | `p_kind` must be `webhook` (or `profile`, for scrape profiles) |
| `invalid_secret_key` | `p_key`: lowercase letters, digits, `_` and `-`, starting with a letter or digit, at most 63 characters |
| `secret_value_required` | `p_value` is empty |

## Do it with the API

Create or update:

```http
POST /rest/v1/rpc/save_webhook
Content-Profile: api_v1
Content-Type: application/json

{
  "p_values": {
    "event": "enrollment.stage_changed",
    "url": "https://n8n.example.com/webhook/crm-stage",
    "filter": { "field": "to_stage_key", "op": "eq", "value": "qualified" },
    "secret_ref": "2f6c1a7e-3b4d-4c5e-9f0a-1b2c3d4e5f6a:webhook:n8n"
  }
}
```

Returns the webhook id. List them (the secret itself is never returned, only `has_secret`):

```http
GET /rest/v1/webhooks?order=created_at
Accept-Profile: api_v1
```

Delete:

```http
POST /rest/v1/rpc/delete_webhook
Content-Profile: api_v1
Content-Type: application/json

{ "p_id": "91a2b3c4-d5e6-4f7a-8b9c-0d1e2f3a4b5c" }
```

Errors of `save_webhook` and `delete_webhook`:

| Error | Meaning |
|---|---|
| `invalid_url` | Not `https://`, or the host is an IP address, `localhost` or an internal name (`kong`, `*.local`, `*.internal`, ...) |
| `unknown_event` | `event` is not an event name or `manual` |
| `invalid_secret_ref` | The reference does not point at this workspace's webhook secrets (for example a mailbox token) |
| `forbidden` | Setting or changing `secret_ref`, or changing the URL of a webhook that has a secret, is for the owner only. Members and integration logins can manage unsigned webhooks |
| `webhook_not_found` | No webhook with that id in your workspace |

### Manual "send to n8n"

Create a webhook with `"event": "manual"`, then fire it for a record:

```http
POST /rest/v1/rpc/trigger_webhook
Content-Profile: api_v1
Content-Type: application/json

{
  "p_webhook_id": "91a2b3c4-d5e6-4f7a-8b9c-0d1e2f3a4b5c",
  "p_subject": { "company_id": "7c1e2f40-5a8b-4c3d-9e1f-2a3b4c5d6e7f" }
}
```

`p_subject` takes `company_id`, `contact_id`, `enrollment_id` and/or `deal_id`. It returns the delivery job id. Every call queues a new delivery. Errors: `webhook_not_found`, `webhook_not_manual` (the webhook listens to an event), `subject_required`, and `company_not_found` and the like for unknown ids.

## What your endpoint receives

### Body

For an event webhook:

```json
{
  "webhook_id": "91a2b3c4-d5e6-4f7a-8b9c-0d1e2f3a4b5c",
  "event": "enrollment.stage_changed",
  "activity_id": "3b5f0c2e-8d41-4a9e-b7a2-1f0d9c6e2a71",
  "occurred_at": "2026-12-04T09:41:12.318+00:00",
  "data": {
    "enrollment_id": "e9f8a7b6-c5d4-4e3f-a2b1-0c9d8e7f6a5b",
    "campaign_id": "5d6e7f80-9a0b-4c1d-8e2f-3a4b5c6d7e8f",
    "from_stage_key": "new",
    "to_stage_key": "qualified",
    "reason": null
  }
}
```

| Key | Meaning |
|---|---|
| `webhook_id` | Which webhook fired |
| `event` | The event name |
| `activity_id` | The timeline row (`timeline?id=eq.<activity_id>`) |
| `occurred_at` | When the event happened (not when it was delivered) |
| `data` | The event payload, as listed on [Events](events.md) |

For a manual webhook (ids only; read the record from the API):

```json
{
  "webhook_id": "91a2b3c4-d5e6-4f7a-8b9c-0d1e2f3a4b5c",
  "event": "manual",
  "subject": { "company_id": "7c1e2f40-5a8b-4c3d-9e1f-2a3b4c5d6e7f" }
}
```

### Headers

The full request for the event body above. The body is compact JSON and its key order can differ from the examples on this page (the database orders keys its own way), which is why you always verify the raw bytes. The signature shown is the real one for this body, `webhook-id`, timestamp and the example secret `whsec_AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA=`:

```http
POST /webhook/crm-stage HTTP/1.1
Host: n8n.example.com
content-type: application/json
webhook-id: 6c7d8e9f-0a1b-4c2d-8e3f-4a5b6c7d8e9f
webhook-timestamp: 1796377272
webhook-signature: v1,N8WVzcV86ALxKAV/S/sitSaRm6/HJcDnsjFd1LQz6+M=

{"data":{"reason":null,"campaign_id":"5d6e7f80-9a0b-4c1d-8e2f-3a4b5c6d7e8f","to_stage_key":"qualified","enrollment_id":"e9f8a7b6-c5d4-4e3f-a2b1-0c9d8e7f6a5b","from_stage_key":"new"},"event":"enrollment.stage_changed","webhook_id":"91a2b3c4-d5e6-4f7a-8b9c-0d1e2f3a4b5c","activity_id":"3b5f0c2e-8d41-4a9e-b7a2-1f0d9c6e2a71","occurred_at":"2026-12-04T09:41:12.318+00:00"}
```

| Header | Meaning |
|---|---|
| `webhook-id` | The delivery job id. It stays the same when a delivery is retried: use it to ignore duplicates |
| `webhook-timestamp` | Unix seconds when this attempt was sent |
| `webhook-signature` | `v1,` + base64 of HMAC-SHA256 over `<webhook-id>.<webhook-timestamp>.<raw body>`. Only present when the webhook has a `secret_ref` |

This is the [Standard Webhooks](https://www.standardwebhooks.com/) scheme, so its libraries verify it for you, as long as the secret is a `whsec_` secret.

### Verifying the signature

1. Take the **raw** request body, byte for byte. Do not parse and re-serialize it.
2. Build the signed text: `webhook-id` + `.` + `webhook-timestamp` + `.` + raw body.
3. Key: for a `whsec_` secret, base64-decode the part after `whsec_`; for any other secret, use the secret text itself.
4. Compute HMAC-SHA256, base64-encode it, and compare (in constant time) with the part after `v1,` in `webhook-signature`.
5. Reject the request when `webhook-timestamp` is more than about 5 minutes away from your clock (replay protection).

A shell check, useful while testing (with the request above saved as `body.json`, it prints `N8WVzcV86ALxKAV/S/sitSaRm6/HJcDnsjFd1LQz6+M=`):

```bash
SECRET='whsec_AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA='
MSG_ID='6c7d8e9f-0a1b-4c2d-8e3f-4a5b6c7d8e9f'
TS='1796377272'
BODY_FILE=body.json   # the raw body exactly as received

KEY_HEX=$(printf '%s' "${SECRET#whsec_}" | base64 -d | xxd -p -c 256)
{ printf '%s.%s.' "$MSG_ID" "$TS"; cat "$BODY_FILE"; } \
  | openssl dgst -sha256 -mac HMAC -macopt hexkey:"$KEY_HEX" -binary | base64
# compare the output with the text after "v1," in webhook-signature
```

### Receiving in n8n

1. Add a **Webhook** node: method `POST`, a path such as `crm-stage`, and turn on the raw body option so the exact bytes are available for the signature check. Use the **production** URL (`https://<your-n8n-host>/webhook/crm-stage`) in `save_webhook`; the test URL works only while the editor is listening.
2. Add a verification step (a Code node, or a Crypto node with HMAC SHA256 and base64 output) that computes the signature as above from the `webhook-id` and `webhook-timestamp` headers and the raw body, followed by an **IF** node that stops the flow when it does not match. The Crypto node takes the key as text, so it only works with a plain (non-`whsec_`) secret, and then the Standard Webhooks libraries no longer work for that secret. With a `whsec_` secret, use a Code node instead: base64-decode the part after `whsec_` into a key (Node's `Buffer.from(..., 'base64')`), compute `crypto.createHmac('sha256', key)` over `id.timestamp.rawBody`, and compare its base64 digest with the header.
3. Use `{{$json.body.event}}` and `{{$json.body.data...}}` in the next nodes, for example to look up the lead with an HTTP Request node to `enrollment_detail?id=eq.{{$json.body.data.enrollment_id}}` (with an integration login, see [Calling the API](../api/calling-the-api.md)).
4. Let the Webhook node answer immediately (2xx). The worker waits at most 15 seconds and never reads the answer body.

## Delivery rules and retries

| Situation | Result | Error text on the job |
|---|---|---|
| 2xx answer | `done`, result `{ "status": 200 }` | |
| 408, 429, 5xx | retried | `webhook_unavailable: http 503` |
| Timeout (15 s) or connection error | retried | `webhook_unreachable: ConnectTimeout` |
| 3xx (redirects are never followed) | `failed`, no retry | `webhook_redirect_not_followed: 301` |
| 401, 403 | `failed`, no retry | `webhook_auth_rejected: http 401` |
| Other 4xx | `failed`, no retry | `webhook_request_rejected: http 404` |
| URL resolves to a private address, or uses a port other than 443 or 8443 | `failed`, no retry | `webhook_blocked_address: ...`, `webhook_blocked_port: 9000` |
| Secret missing from Vault, or a `whsec_` secret that is not valid base64 | `failed`, no retry | `secret_unavailable: webhook`, `webhook_secret_invalid` |
| Webhook deleted before delivery | `failed`, no retry | `webhook_not_found` |

Retries wait 1, 2, 4 and 8 minutes. After 5 attempts the delivery is `dead`: it shows on the timeline as `job.dead`, but a dead delivery is never sent to `job.dead` webhooks. There is no API call to resend a failed or dead event delivery; see [jobs and the worker](jobs-worker.md) for options.

Delivery checks the address again after DNS: a public-looking name that resolves to a private or local address is refused.

## Good to know

:::tip
Deliveries can arrive twice (a retry after a timeout your endpoint actually processed) and out of order (the worker runs several deliveries at once). Deduplicate on `webhook-id`, and use `occurred_at` when order matters.
:::

:::warning
Your endpoint must be reachable from the worker on the public internet, over https on port 443 or 8443. `http://localhost:5678` (a local n8n) is refused when you save; an https URL on another port is accepted by `save_webhook` but every delivery then fails with `webhook_blocked_port`. For a local n8n, put it behind an https tunnel with a public host name.
:::

:::note
Webhooks are fired by events only. Notes and a `failed` job (one that was not retried) fire nothing.
:::

## Related

- [Events](events.md): every payload
- [Background jobs and the worker](jobs-worker.md)
- [Realtime](realtime.md): the in-app alternative for live updates
- [Workspaces and access](../data-model/workspaces-access.md): owner and integration roles
- [Calling the API](../api/calling-the-api.md)
