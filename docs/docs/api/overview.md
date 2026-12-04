---
title: "Building on the API"
sidebar_position: 1
description: "The api_v1 contract: read views, write RPCs, versioning, generated types, the ext schema, and the full list of views and RPCs."
---

# Building on the API

:::tip TL;DR
Everything the product does is reachable through one schema, `api_v1`: read the views with GET, change anything by calling an RPC with POST. This page is the contract and the full list; the other pages show how to call it, what errors look like and which calls a UI needs.
:::

## When you need this

- You are an **integrator** building a UI, an n8n flow or a script for a client.
- You are a **business owner** who wants to automate one step (import leads, push a qualified lead to another tool) without touching the database.

There is no built-in UI in v1. Anything a screen would do is an API call; [Building a UI: views and RPCs per step](./ui-daily-flow.md) maps the daily work to those calls.

## How it works

```mermaid
flowchart LR
  subgraph Clients
    UI[Your UI]
    N8N[n8n / scripts<br/>integration user]
    W[Worker<br/>role worker]
  end
  subgraph Supabase
    API["api_v1<br/>read views + RPCs"]
    CORE[(Tables<br/>not exposed)]
    EXT["ext<br/>your own objects"]
  end
  UI -->|GET views, POST rpc| API
  N8N -->|GET views, POST rpc| API
  W -->|worker RPCs only| API
  API --> CORE
  EXT -->|calls api_v1 RPCs| API
```

The rules of the contract:

| Rule | What it means for you |
|---|---|
| Only `api_v1` is exposed | The local API serves one schema, `api_v1`. Tables are not reachable through the API. |
| Reads are views | Every list and detail is a view (`GET /rest/v1/<view>`). Views read through row-level security, so you only ever see rows of workspaces you are an active member of. |
| Writes are RPCs | Clients never write tables. Every change is a function call (`POST /rest/v1/rpc/<name>`), so every rule (do-not-contact, fact priority, stage rules, events) runs whoever calls. |
| Additive within a version | Inside `api_v1` things are only added (new views, new columns, new RPCs, new optional arguments). Nothing you use is renamed or removed. |
| Breaking changes get a new version | A breaking change ships as `api_v2` next to `api_v1`. Old clients keep working on `api_v1` until they move. |
| Events are part of the contract | Event names and payloads sent to [webhooks](../events-automation/webhooks.md) and [Realtime](../events-automation/realtime.md) are as stable as the views and RPCs. |

### Who calls what

| Caller | Logs in as | May use |
|---|---|---|
| Your UI | A person: role `owner` or `member` | All views, all client RPCs; `owner` also the owner-only RPCs |
| n8n, scripts, other tools | An integration user: role `integration` | All views, all client RPCs (not owner-only ones) |
| The worker | A login with role `worker` | Worker RPCs only; it reads no views |
| Edge functions `ingest` and `gmail-oauth-callback` | The service role | `ingest_lead`, `check_oauth_state`, `store_mailbox_token` |

Roles and memberships are explained in [Workspaces and access](../data-model/workspaces-access.md). How to log in and which headers to send: [Calling the API](./calling-the-api.md).

## Generated TypeScript types

The repository keeps a generated type file for `api_v1`: every view's row type and every RPC's argument names and return type.

```bash
npm run types        # regenerates types/api_v1.ts from the running local database
npm run types:check  # compiles it
```

Run it in `v2/` with the local Supabase started. Use it with supabase-js (`createClient<Database>(…)`) or just as a reference for exact argument names (`p_company_ids`, `p_stage_key`, …).

## Your own extensions: the `ext` schema

The product does not create an `ext` schema; it is a convention you set up when a client needs its own tables, views or business rules. Done this way, your additions survive product upgrades:

- Create the schema yourself (in your own migration) and keep everything of yours in it. The product's migrations never touch `ext`.
- Grant what clients need: `grant usage on schema ext to authenticated;`, `grant execute on function ext.<name> to authenticated;`, `grant select on ext.<view> to authenticated;`. Like `api_v1`, give nothing to `anon`.
- Change product data only by calling `api_v1` RPCs from your functions, so the product's rules still run.
- Write your functions as **security invoker** (the default; do not add `security definer`). Then the `api_v1` RPCs you call see the real caller: their login, role and `x-workspace-id`. A security definer function would run as its owner and lose the caller's workspace and role.
- Give your own tables a `workspace_id` and row-level security so one workspace never sees another's rows.
- To call your objects over HTTP, add `ext` to the exposed schemas of the API (next to `api_v1`) and send `Accept-Profile: ext` / `Content-Profile: ext`.

```sql
create schema ext;
grant usage on schema ext to authenticated;

create function ext.qualify_and_note(p_enrollment_id uuid, p_text text)
returns void
language sql
set search_path = ''
begin atomic
  select api_v1.move_stage(p_enrollment_id, 'qualified', null);
  select api_v1.add_note(jsonb_build_object('enrollment_id', p_enrollment_id), p_text);
end;

grant execute on function ext.qualify_and_note(uuid, text) to authenticated;
```

:::note
Locally only `api_v1` is exposed, and the product has no `ext` events or custom job kinds yet. Changing product tables or `api_v1` functions yourself is not supported: it turns the install into a fork that upgrades will break.
:::

## All read views

Each view links to the page that explains its data.

| Area | View | Shows | Explained in |
|---|---|---|---|
| Workspace | `workspaces` | Your workspaces, your role in each, settings | [Workspaces and access](../data-model/workspaces-access.md) |
| Workspace | `members` | Members of your workspaces with email and role | [Workspaces and access](../data-model/workspaces-access.md) |
| CRM | `companies` | Company list: core columns, attributes, primary contact, domain, last activity | [Companies and contacts](../data-model/companies-contacts.md) |
| CRM | `company_detail` | One company with presences, contacts, enrollments, deals, latest crawl | [Companies and contacts](../data-model/companies-contacts.md) |
| CRM | `contacts` | Contacts with company name and `is_primary` | [Companies and contacts](../data-model/companies-contacts.md) |
| CRM | `facts` | Value history of every field with source, priority and page | [Fields and facts](../data-model/fields-facts.md) |
| CRM | `suppressions` | Do-not-contact entries | [Do-not-contact](../data-model/do-not-contact.md) |
| CRM | `segments` | Saved filters and static lists with member count | [Companies and contacts](../data-model/companies-contacts.md) |
| Campaigns | `campaigns` | Campaigns with funnel counts (`enrolled_count`, `crawled_count`, `contacted_count`, `replied_count`, `stage_counts`) | [Campaigns](../campaigns/campaigns.md) |
| Campaigns | `campaign_board` | Enrollments of a campaign with stage, contact, crawl status, `latest_jobs`, `latest_enrichments` | [Enrollments](../campaigns/enrollments.md) |
| Campaigns | `enrollment_detail` | One enrollment with its messages, tasks and timeline | [Enrollments](../campaigns/enrollments.md) |
| Campaigns | `pipelines`, `stages` | Pipelines and their ordered stages (`is_automatic`) | [Pipelines and stages](../campaigns/pipelines-stages.md) |
| Campaigns | `qualification_rules` | Rules per campaign | [Qualification rules](../campaigns/qualification-rules.md) |
| Campaigns | `deal_board` | Deals with stage and value | [Deals](../campaigns/deals.md) |
| Outreach | `inbox` | Messages: drafts, approved, scheduled, sent, replies | [Mailboxes and sending](../outreach/mailboxes-sending.md) |
| Outreach | `templates`, `sequence_steps` | Template versions with their placeholders; steps per campaign | [Templates and sequences](../outreach/templates-sequences.md) |
| Outreach | `sender_identities` | Sender addresses with mailbox and `connected` flag | [Mailboxes and sending](../outreach/mailboxes-sending.md) |
| Outreach | `my_tasks` | Open tasks with `is_mine` | [Replies and follow-ups](../outreach/replies-follow-ups.md) |
| Crawling | `crawl_runs` | Crawl results: status, error, signals, extracts (found emails), screenshots | [Crawling and enrichment](../crawling-enrichment/overview.md) |
| Crawling | `scrape_profiles`, `signals`, `enrichers` | Crawl, signal and enricher configuration | [Scrape profiles](../crawling-enrichment/scrape-profiles.md), [Signals](../crawling-enrichment/signals.md), [Enrichers](../crawling-enrichment/enrichers.md) |
| Fields | `field_definitions` | Custom fields per entity (and per campaign) | [Fields and facts](../data-model/fields-facts.md) |
| Automation | `timeline` | Activities of a company, contact, enrollment or deal | [Timeline](../events-automation/timeline.md) |
| Automation | `jobs` | Background work and its status | [Jobs and the worker](../events-automation/jobs-worker.md) |
| Automation | `webhooks` | Outgoing webhooks (`has_secret`, never the secret) | [Webhooks](../events-automation/webhooks.md) |

## All RPCs

Argument names are the real ones; optional arguments are marked `?`. Unless marked otherwise, any `owner`, `member` or `integration` member may call an RPC.

### Data and fields

| RPC | Does | Explained in |
|---|---|---|
| `set_fields(p_entity, p_id, p_values, p_source?, p_source_url?)` | The only way to change field values and core columns; writes facts | [Fields and facts](../data-model/fields-facts.md) |
| `retract_fact(p_fact_id)` | Withdraws one value | [Fields and facts](../data-model/fields-facts.md) |
| `define_field(p_entity, p_key, p_label, p_type, p_options?, p_campaign_id?)` | Adds a custom field | [Fields and facts](../data-model/fields-facts.md) |
| `update_field(p_id, p_label?, p_options?)` | Renames a field or changes its options | [Fields and facts](../data-model/fields-facts.md) |

### Companies and contacts

| RPC | Does | Explained in |
|---|---|---|
| `upsert_company(p_values, p_presences?, p_source?)` | Creates or finds a company (dedup by tax/reg number and website) | [API import](../lead-sources/api-import.md) |
| `add_presence(p_company_id, p_contact_id, p_kind, p_url, p_identifier?)` | Adds a website, Maps listing or profile | [Companies and contacts](../data-model/companies-contacts.md) |
| `pick_contact(p_company_id, p_email?, p_phone?, p_name?, p_source_url?)` | "Select this": creates or updates a contact and makes it primary | [Companies and contacts](../data-model/companies-contacts.md) |
| `upsert_contact(p_values)` | Creates or updates a contact by hand | [Companies and contacts](../data-model/companies-contacts.md) |
| `set_primary_contact(p_company_id, p_contact_id)` | Changes the primary contact | [Companies and contacts](../data-model/companies-contacts.md) |
| `merge_companies(p_loser, p_winner)`, `merge_contacts(p_loser, p_winner)` | Merges duplicates and repoints everything | [Companies and contacts](../data-model/companies-contacts.md) |
| `archive(p_entity, p_id)`, `restore(p_entity, p_id)` | Soft delete and undo, for a `company`, `contact` or `campaign` | [Companies and contacts](../data-model/companies-contacts.md) |
| `assign_owner(p_entity, p_id, p_user_id)` | Sets the owner of a record | [Companies and contacts](../data-model/companies-contacts.md) |
| `add_note(p_subject, p_text)` | Note on the timeline | [Timeline](../events-automation/timeline.md) |
| `create_task(p_subject, p_kind, p_due_at, p_owner?, p_notes?)`, `complete_task(p_id)` | Tasks | [Replies and follow-ups](../outreach/replies-follow-ups.md) |
| `add_suppression(p_kind, p_value, p_reason?)` | Adds an email or domain to do-not-contact | [Do-not-contact](../data-model/do-not-contact.md) |
| `remove_suppression(p_id)` | **Owner only.** Removes a do-not-contact entry | [Do-not-contact](../data-model/do-not-contact.md) |
| `save_segment(p_values)`, `add_to_segment(p_segment_id, p_company_ids)`, `remove_from_segment(p_segment_id, p_company_ids)` | Saved filters and static lists | [Companies and contacts](../data-model/companies-contacts.md) |
| `segment_companies(p_segment_id)` | Returns the companies of a segment (rows shaped like `companies`) | [Companies and contacts](../data-model/companies-contacts.md) |
| `erase_company(p_company_id, p_suppress?)`, `erase_contact(p_contact_id, p_suppress?)` | **Owner only.** Hard-deletes personal data (GDPR erasure), optionally suppressing the emails | [Do-not-contact](../data-model/do-not-contact.md) |

### Campaigns, leads and deals

| RPC | Does | Explained in |
|---|---|---|
| `create_campaign(p_values)`, `update_campaign(p_id, p_values)` | Creates or changes a campaign | [Campaigns](../campaigns/campaigns.md) |
| `save_pipeline(p_values)` | Creates or changes a pipeline and its stages | [Pipelines and stages](../campaigns/pipelines-stages.md) |
| `save_qualification_rules(p_campaign_id, p_rules)` | Replaces a campaign's rules | [Qualification rules](../campaigns/qualification-rules.md) |
| `enroll(p_campaign_id, p_company_ids?, p_contact_ids?, p_source?)` | Puts leads into a campaign; returns the enrollment ids | [Enrollments](../campaigns/enrollments.md) |
| `move_stage(p_enrollment_id, p_stage_key, p_reason?)` | Manual stage change with an outcome reason | [Enrollments](../campaigns/enrollments.md) |
| `create_deal(p_enrollment_id, p_company_id, p_values?)` | Hands a lead to sales | [Deals](../campaigns/deals.md) |
| `move_deal(p_deal_id, p_stage_key)`, `close_deal(p_deal_id, p_won, p_reason?)` | Moves or closes a deal | [Deals](../campaigns/deals.md) |

### Outreach

| RPC | Does | Explained in |
|---|---|---|
| `save_template(p_values)`, `activate_template(p_id)` | Saves a new template version, makes a version active | [Templates and sequences](../outreach/templates-sequences.md) |
| `save_sequence_steps(p_campaign_id, p_steps)` | Replaces a campaign's steps | [Templates and sequences](../outreach/templates-sequences.md) |
| `draft_message(p_enrollment_id, p_step_id?)` | Fills the active template into a draft; refuses on an empty placeholder | [Templates and sequences](../outreach/templates-sequences.md) |
| `approve_message(p_message_id)` | Approves a draft and does the campaign's `default_send_mode` | [Mailboxes and sending](../outreach/mailboxes-sending.md) |
| `create_gmail_draft(p_message_id)`, `send_now(p_message_id)`, `schedule_message(p_message_id, p_send_at)`, `unschedule_message(p_message_id)` | Per-message delivery | [Mailboxes and sending](../outreach/mailboxes-sending.md) |
| `mark_sent(p_message_id, p_sent_at?)` | Records a message you sent yourself | [Mailboxes and sending](../outreach/mailboxes-sending.md) |
| `save_mail_account(p_provider, p_login_email)`, `save_sender_identity(p_values)` | Mailboxes and sender addresses | [Mailboxes and sending](../outreach/mailboxes-sending.md) |
| `start_mailbox_connect(p_mail_account_id)` | **Owner only.** Starts the Gmail connection (returns the OAuth state) | [Mailboxes and sending](../outreach/mailboxes-sending.md) |

### Crawling, enrichment and lead sources

| RPC | Does | Explained in |
|---|---|---|
| `queue_crawl(p_company_ids, p_profile_id?)` | Queues crawls; returns how many were queued | [Crawling and enrichment](../crawling-enrichment/overview.md) |
| `save_scrape_profile(p_values)` | Saves a crawl configuration (changing `secret_refs` is **owner only**) | [Scrape profiles](../crawling-enrichment/scrape-profiles.md) |
| `save_signal(p_values)`, `backfill_signal(p_signal_id)` | Saves a signal; re-checks it against stored crawls | [Signals](../crawling-enrichment/signals.md) |
| `save_enricher(p_values)`, `run_enricher(p_enricher_id, p_company_ids)` | Saves an enricher; queues it for companies (also "re-run registry") | [Enrichers](../crawling-enrichment/enrichers.md) |
| `maps_search(p_query, p_location?, p_campaign_id?)` | Queues a Maps search that creates companies (and enrolls them) | [Maps search](../lead-sources/maps-search.md) |

### Automation and workspace

| RPC | Does | Explained in |
|---|---|---|
| `save_webhook(p_values)`, `delete_webhook(p_id)` | Outgoing webhooks (changing the secret, or the URL of a signed webhook, is **owner only**) | [Webhooks](../events-automation/webhooks.md) |
| `trigger_webhook(p_webhook_id, p_subject)` | The manual "send to n8n" call | [Webhooks](../events-automation/webhooks.md) |
| `update_workspace_settings(p_values)` | **Owner only.** Recrawl interval, form rate limit, form campaign | [Workspaces and access](../data-model/workspaces-access.md) |
| `store_secret(p_kind, p_key, p_value)` | **Owner only.** Stores a secret in Vault (webhook or scrape-profile secret) | [Webhooks](../events-automation/webhooks.md) |
| `rotate_ingest_key()` | **Owner only.** Creates a new website-form key (shown once) | [Website form](../lead-sources/website-form.md) |

### Worker only (role `worker`)

Your UI and integrations never call these; every other caller gets `forbidden`.

| RPC | Does |
|---|---|
| `claim_jobs(p_kinds, p_n, p_worker, p_lease_seconds?)` | Takes the next jobs with their context |
| `renew_job(p_job_id, p_worker, p_lease_seconds?)` | Extends a lease |
| `complete_job(p_job_id, p_worker, p_result?)`, `fail_job(p_job_id, p_worker, p_error, p_retry?)` | Finishes a job |
| `release_job(p_job_id, p_worker)` | Hands a job back on shutdown |
| `save_crawl_run(p_job_id, p_worker, p_values)` | Stores a crawl |
| `save_registry_result(p_job_id, p_worker, p_data)` | Stores a registry lookup |
| `sync_relevance(p_job_id, p_worker, p_items)`, `save_messages(p_job_id, p_worker, p_sender_identity_id, p_messages, p_cursor)` | Gmail sync |
| `read_secret(p_ref)` | Reads a secret the workspace references |

See [Jobs and the worker](../events-automation/jobs-worker.md).

### Service role only

`ingest_lead(p_key, p_payload)` (behind the [website form](../lead-sources/website-form.md)), `check_oauth_state(p_state)` and `store_mailbox_token(p_state, p_token)` (behind the Gmail callback). Logged-in users cannot call them.

## Good to know

:::tip
The generated `types/api_v1.ts` is the quickest way to check an argument name or a view column. If a call fails with `PGRST202` (function not found), the argument names or types do not match.
:::

:::warning
Scheduled work (follow-up drafts, recrawls, Gmail sync, job recovery) runs inside the database on pg_cron and has no RPC. Do not try to trigger it from outside.
:::

## Related

- [Calling the API](./calling-the-api.md)
- [Errors](./errors.md)
- [Building a UI: views and RPCs per step](./ui-daily-flow.md)
- [Events](../events-automation/events.md)
