---
title: "Quickstart"
sidebar_position: 2
description: "From an empty machine to the first leads in a campaign: local stack, workspace with a pack, worker, sender, Maps search."
---

# Quickstart

:::tip TL;DR
Start the local stack, create a workspace with the `hu-webshop` pack, start the worker, add a sender and a Maps enricher, create a campaign with triage rules, and run one Maps search into it. About 30 minutes; at the end the worker is crawling real companies and sorting them into Strong, Needs check and Dead.
:::

## What you need

- A Mac or Linux machine with **Docker** and **Node.js** (24 is used for these docs; the backend needs any current Node).
- The repository, with a terminal in its `v2/` folder.
- A **SerpAPI** key for Maps searches (paid per search page).
- Optional, for the full `hu-webshop` chain: an **Anthropic API key** (the AI lead qualifier) and access to a **beszamoloscraper** service (the Hungarian registry lookup). Without them crawling and triage still work; those enrichment jobs fail visibly instead.

:::note
Everything runs on a local Supabase stack in Docker. There is no cloud deployment guide yet.
:::

```mermaid
flowchart LR
  A[1 Local stack] --> B[2 Workspace + pack] --> C[3 Sign in] --> D[4 Worker]
  D --> E[5 Sender] --> F[6 Maps enricher] --> G[7 Campaign + rules] --> H[8 Maps search] --> I[9 Watch the leads]
```

## 1. Start the local stack

```bash
npm install --ignore-scripts
npx supabase start
npm run db:reset
```

`supabase start` prints the local URLs and keys; `npx supabase status` shows them again. You need:

| Value | Where it is used |
|---|---|
| API URL, `http://127.0.0.1:54321` | Every API call |
| Publishable (anon) key | The `apikey` header of every call, and the worker's `SUPABASE_PUBLISHABLE_KEY` |
| Studio, `http://127.0.0.1:54323` | Looking at the data in a browser |

## 2. Create a workspace with the hu-webshop pack

```bash
scripts/create-workspace.sh owner@youragency.example "My agency" hu-webshop
```

It asks for a password (12+ characters), creates the login (self sign-up is off), a workspace that login owns, and installs the [hu-webshop pack](./packs/hu-webshop.md): company fields, 17 crawl signals, the default scrape profile, the registry and AI enrichers, and the Outreach and Sales pipelines. It prints the owner user id and the **workspace id**; keep both.

## 3. Sign in and call the API

Get an access token with the owner's email and password:

```http
POST http://127.0.0.1:54321/auth/v1/token?grant_type=password
apikey: <publishable key>
Content-Type: application/json

{ "email": "owner@youragency.example", "password": "<the password you chose>" }
```

Every following call sends these headers (the examples below show only the profile header):

```http
apikey: <publishable key>
Authorization: Bearer <access_token>
Accept-Profile: api_v1
```

Use `Accept-Profile: api_v1` for reads (`GET /rest/v1/<view>`) and `Content-Profile: api_v1` for RPCs (`POST /rest/v1/rpc/<name>`). Details, token refresh and the `x-workspace-id` header: [Calling the API](./api/calling-the-api.md).

Check that the pack is there:

```http
GET /rest/v1/pipelines?select=id,name,kind
Accept-Profile: api_v1
```

```json
[
  { "id": "3f6c1d2e-8a41-4b7e-9c55-0d2a6b1e7f10", "name": "Outreach", "kind": "outreach" },
  { "id": "8b2e4c6a-0d1f-4e3a-9b5c-7d9e1f3a5b7c", "name": "Sales", "kind": "sales" }
]
```

Keep the Outreach pipeline id.

## 4. Start the worker

The worker runs all background work (crawls, enrichment, sending). It logs in as its own member with role `worker`:

```bash
scripts/create-worker.sh <workspace_id> worker@youragency.example
cp worker/.env.example worker/.env
```

Fill `worker/.env`:

```bash
SUPABASE_URL=http://host.docker.internal:54321
SUPABASE_PUBLISHABLE_KEY=<publishable key>
WORKER_EMAIL=worker@youragency.example
WORKER_PASSWORD=<the worker password>
WORKSPACE_ID=<workspace_id>
WORKER_KINDS=crawl,backfill,enrich,purge,webhook
SERPAPI_KEY=<your SerpAPI key>
ANTHROPIC_API_KEY=<your Anthropic key, optional>
```

Then start it:

```bash
docker compose up -d --build worker
```

`WORKER_KINDS` decides which jobs this worker takes: `crawl` and `backfill` for websites, `enrich` for Maps and AI, `registry` for the registry lookup, `purge` and `webhook` for file clean-up and webhook deliveries (no keys needed), and later `send` and `sync` for email. List a kind only when its settings are filled: the worker refuses to start when a listed kind has no configured provider (`enrich` needs at least one of `SERPAPI_KEY`, `ANTHROPIC_API_KEY` or the `LLM_*` pair; `registry` needs all three `BESZAMOLO_*` settings). A kind that no worker lists just waits in the queue. Without `ANTHROPIC_API_KEY` the pack's AI qualifier jobs fail with `provider_not_configured: anthropic_claude`, visibly and harmlessly. To add the registry lookup later, start a beszamoloscraper service, set `BESZAMOLO_URL`, `BESZAMOLO_USER` and `BESZAMOLO_PASSWORD`, add `registry` and restart ([Registry lookup](./crawling-enrichment/registry-lookup.md)). All settings: [Background jobs and the worker](./events-automation/jobs-worker.md).

:::warning
The pack's AI lead qualifier runs automatically after every successful crawl when `enrich` is claimed and `ANTHROPIC_API_KEY` is set. Each run is a paid Claude call. Start with a small search.
:::

## 5. Add a mailbox and a sender identity

A campaign needs a sender. You can create it now and connect Gmail later (see [Mailboxes and sending](./outreach/mailboxes-sending.md)); nothing is sent before that.

```http
POST /rest/v1/rpc/save_mail_account
Content-Profile: api_v1
Content-Type: application/json

{ "p_provider": "gmail", "p_login_email": "anna@youragency.example" }
```

It returns the mail account id. Then the identity that appears in the From header:

```http
POST /rest/v1/rpc/save_sender_identity
Content-Profile: api_v1
Content-Type: application/json

{
  "p_values": {
    "mail_account_id": "<mail account id>",
    "email": "anna@youragency.example",
    "display_name": "Anna from My agency",
    "signature_html": "<p>Anna<br>My agency</p>"
  }
}
```

Keep the returned sender identity id.

## 6. Add a Maps enricher

The pack does not include a Maps search (it needs your SerpAPI key and your market). Add one:

```http
POST /rest/v1/rpc/save_enricher
Content-Profile: api_v1
Content-Type: application/json

{
  "p_values": {
    "kind": "maps",
    "name": "Google Maps (SerpAPI)",
    "config": { "provider": "serpapi_maps", "max_results": 20, "hl": "hu", "country": "HU" }
  }
}
```

`max_results` is how many places one search may return (20 per paid SerpAPI page, at most 120). `country` must be two upper-case letters. More: [Maps enricher](./crawling-enrichment/maps-enricher.md).

## 7. Create a campaign and its triage rules

```http
POST /rest/v1/rpc/create_campaign
Content-Profile: api_v1
Content-Type: application/json

{
  "p_values": {
    "name": "Building-material webshops, Győr",
    "pipeline_id": "<Outreach pipeline id>",
    "sender_identity_id": "<sender identity id>",
    "default_send_mode": "draft_only"
  }
}
```

It returns the campaign id. Without its own scrape profile the campaign uses the pack's default profile. Now the rules that sort its leads (the pack's typical set, explained in [Qualification rules and triage](./campaigns/qualification-rules.md)):

```http
POST /rest/v1/rpc/save_qualification_rules
Content-Profile: api_v1
Content-Type: application/json

{
  "p_campaign_id": "<campaign id>",
  "p_rules": [
    { "condition": { "field": "crawl_status", "op": "in", "value": ["failed", "empty"] },
      "stage_key": "dead", "outcome_reason": "no pages / blocked" },
    { "condition": { "all": [
        { "field": "crawl_status", "op": "eq", "value": "done" },
        { "field": "tax_no", "op": "exists" },
        { "field": "reg_no", "op": "exists" },
        { "any": [ { "field": "webshop_engine", "op": "exists" },
                   { "field": "has_webshop_cart", "op": "eq", "value": true } ] }
      ] },
      "stage_key": "strong" },
    { "condition": { "field": "crawl_status", "op": "eq", "value": "done" },
      "stage_key": "needs_check", "outcome_reason": "missing data" }
  ]
}
```

A lead that matches no rule stays in the first stage, `new`, until its crawl finishes.

## 8. Run a Maps search into the campaign

```http
POST /rest/v1/rpc/maps_search
Content-Profile: api_v1
Content-Type: application/json

{ "p_query": "építőanyag webáruház", "p_location": "Győr, Hungary", "p_campaign_id": "<campaign id>" }
```

It returns a job id. The worker runs the search, creates the companies (or finds the ones you already have), enrolls them into the campaign, and queues a crawl for each website. More: [Maps search](./lead-sources/maps-search.md).

## 9. Watch the leads arrive and sort themselves

The search job:

```http
GET /rest/v1/jobs?id=eq.<job id>&select=kind,status,attempts,last_error,result
Accept-Profile: api_v1
```

The campaign's leads, with their stage and crawl status:

```http
GET /rest/v1/campaign_board?campaign_id=eq.<campaign id>&select=company_name,stage_key,outcome_reason,crawl_status,crawl_error,latest_enrichments
Accept-Profile: api_v1
```

Within minutes the leads move from `new` to `strong`, `needs_check` or `dead` as crawls, registry lookups and the AI qualifier finish. A failing job shows its reason in `crawl_error`, `latest_jobs` or `latest_enrichments`; nothing fails silently. The columns are explained in [Enrollments](./campaigns/enrollments.md).

## If something does not move

| Symptom | Likely cause |
|---|---|
| `maps_enricher_missing` | Step 6 was skipped, or the enricher is disabled |
| The Maps job stays `queued` | The worker is not running or `enrich` is not in `WORKER_KINDS` (`docker compose logs worker`) |
| The worker keeps restarting | A kind in `WORKER_KINDS` has no provider settings (`docker compose logs worker` names it) |
| The Maps job fails with `provider_not_configured: serpapi_maps` | `SERPAPI_KEY` is missing in `worker/.env`; restart the worker after adding it |
| Leads stay in `new` | Crawls are not running (`crawl` not in `WORKER_KINDS`), or they have not finished yet |
| Registry jobs stay `queued` | `registry` is not in `WORKER_KINDS` (expected until you add the registry service) |
| AI jobs fail with `provider_not_configured: anthropic_claude` | `ANTHROPIC_API_KEY` is not set |

## Next

- [Tutorial](./tutorial.md): the same campaign end to end, through lead review, drafts, sending, a reply and a deal.
- [Concepts](./concepts.md): what each part means.
