---
title: "Calling the API"
sidebar_position: 2
description: "Sign in, send the right headers, pick a workspace, read views with filters and paging, call RPCs, and set up integration users."
---

# Calling the API

:::tip TL;DR
Sign in through Supabase Auth to get an access token, then call `/rest/v1/<view>` (GET) and `/rest/v1/rpc/<name>` (POST) with `apikey`, `Authorization: Bearer <token>`, the `api_v1` profile header and, if the login belongs to more than one workspace, `x-workspace-id` on every read and write.
:::

## When you need this

Whenever you talk to the CRM from code: your own UI, an n8n flow, a script that imports leads. Every other page of these docs shows calls in a short form; this page explains the headers they leave out.

## Where the API is

For now the product runs on a **local Supabase** only (there is no cloud deploy guide yet). After `npx supabase start` in `v2/`:

| What | URL |
|---|---|
| API (REST, Auth, Storage, Realtime) | `http://127.0.0.1:54321` |
| Studio (database browser) | `http://127.0.0.1:54323` |

`npx supabase status` (run in `v2/`; the repo pins Supabase CLI 3.5.0) prints the URLs and the keys. Two matter here:

- the **publishable (anon) key**: public, goes in the `apikey` header of every call (the worker's `.env` calls it `SUPABASE_PUBLISHABLE_KEY`);
- the **service role key** (`SERVICE_ROLE_KEY` in `npx supabase status -o json`, which the repo scripts read): full admin power, used only by the setup scripts. Never put it in a client or an n8n flow.

## Sign in

Self sign-up is off. Logins are created by whoever runs the installation (see [Logins for people and tools](#logins-for-people-and-tools) below). A login signs in with the Supabase Auth password grant:

```http
POST /auth/v1/token?grant_type=password
apikey: <publishable key>
Content-Type: application/json

{ "email": "owner@example.com", "password": "correct-horse-battery-staple" }
```

The answer:

```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9…",
  "token_type": "bearer",
  "expires_in": 3600,
  "expires_at": 1796400000,
  "refresh_token": "v1.Mx3kq…",
  "user": { "id": "5b0c9a1e-2f7d-4c1a-9e33-1a2b3c4d5e6f", "email": "owner@example.com" }
}
```

The access token lives one hour (`jwt_expiry` 3600 s). Before it expires, get a new one with the refresh token:

```http
POST /auth/v1/token?grant_type=refresh_token
apikey: <publishable key>
Content-Type: application/json

{ "refresh_token": "v1.Mx3kq…" }
```

Refresh-token rotation is on: every refresh answers with a **new** `refresh_token` and the old one stops working (after a 10-second grace period). Store the new one each time, or the next refresh fails and the login has to sign in with its password again.

supabase-js does all of this for you (`supabase.auth.signInWithPassword({ email, password })`, automatic refresh).

## The headers

| Header | Value | When |
|---|---|---|
| `apikey` | The publishable (anon) key | Every call |
| `Authorization` | `Bearer <access token>` | Every call. Without it you are anonymous and nothing in `api_v1` is allowed |
| `Accept-Profile` | `api_v1` | Reads (GET) |
| `Content-Profile` | `api_v1` | RPC calls (POST) |
| `Content-Type` | `application/json` | RPC calls |
| `x-workspace-id` | A workspace id | Reads and RPC calls, when the login is a member of more than one workspace (see below) |

`api_v1` is the only exposed schema, so the profile headers are optional today; send them anyway, so your client keeps working when `api_v2` appears next to it.

A complete read:

```http
GET /rest/v1/campaigns?select=id,name,status,enrolled_count
apikey: <publishable key>
Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9…
Accept-Profile: api_v1
x-workspace-id: 3f2a8c10-6b1d-4e0f-8a55-0c9e7d1b2a44
```

The same as curl:

```bash
curl "http://127.0.0.1:54321/rest/v1/campaigns?select=id,name,status,enrolled_count" \
  -H "apikey: $PUBLISHABLE_KEY" \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Accept-Profile: api_v1"
```

## Choosing the workspace: `x-workspace-id`

Every request, a read of a view as well as an RPC, works in exactly one workspace. It is chosen like this:

1. If the request has an `x-workspace-id` header, that workspace, provided the login is an active member of it.
2. Otherwise, the login's only workspace.
3. Otherwise (several memberships, no header) the request is refused.

| Error | SQLSTATE | When |
|---|---|---|
| `workspace_ambiguous` | 22023 | The login is in more than one workspace and no header was sent (RPCs and reads) |
| `not_a_member` | 42501 | The header names a workspace the login is not an active member of (also: a deactivated membership, or no membership at all) |
| `invalid_workspace_header` | 22023 | The header is not a UUID |

Find your workspaces and your role in each. The `workspaces` view is the one exception to the rule above: it always lists every workspace of the login, so you can call it without the header and then choose:

```http
GET /rest/v1/workspaces?select=id,name,role
Accept-Profile: api_v1
```

```json
[
  { "id": "3f2a8c10-6b1d-4e0f-8a55-0c9e7d1b2a44", "name": "My agency", "role": "owner" }
]
```

:::warning
**A login in several workspaces must send the header on reads too.** Every view except `workspaces` shows only the selected workspace, so rows of two clients never mix in one answer. Without the header such a login gets `workspace_ambiguous` on a read, but not always: a read that finds no rows at all may simply return an empty list instead of the error. Do not treat an empty answer as proof that the header is right; send it on every call.

Two things are addressed by workspace id rather than by the header, so they stay open for every workspace the login belongs to: Realtime (the login may join the `workspace:<id>` topic of each of its workspaces) and the crawl files in Storage. Subscribe to and download from the workspace you selected.
:::

## Reading views

Views are read with GET and the standard PostgREST query language.

### Choose columns

```http
GET /rest/v1/campaign_board?select=id,company_name,domain,stage_key,crawl_status,latest_jobs&campaign_id=eq.9d4e2b71-0c3a-4f8e-b6a2-5e1f7c9d0a13
Accept-Profile: api_v1
```

Without `select` you get every column. Ask only for what you show; some views carry large JSON (`company_detail`, `crawl_runs.extracts`).

### Filter

| Filter | Example |
|---|---|
| Equal / not equal | `stage_key=eq.strong`, `status=neq.done` |
| Comparisons | `next_action_at=lte.2026-12-10T00:00:00Z` |
| List | `status=in.(failed,dead)` |
| Null | `archived_at=is.null`, `contact_email=not.is.null` |
| Text match | `name=ilike.*webshop*` |
| Inside JSON | `company_attributes->>webshop_engine=eq.shoprenter`, `attributes->>has_webshop=eq.true` |
| Either / or | `or=(crawl_status.eq.failed,crawl_status.is.null)` |

Several filters are combined with AND:

```http
GET /rest/v1/inbox?direction=eq.out&status=eq.draft&campaign_id=eq.9d4e2b71-0c3a-4f8e-b6a2-5e1f7c9d0a13
Accept-Profile: api_v1
```

### Order and page

```http
GET /rest/v1/companies?select=id,name,domain,last_activity_at&order=last_activity_at.desc.nullslast,name&limit=50&offset=100
Accept-Profile: api_v1
Prefer: count=exact
```

- `order=column.asc|desc[.nullsfirst|.nullslast]`, several columns separated by commas.
- `limit` and `offset` page through the result. A single response never has more than **1000 rows** (`max_rows`), whatever you ask.
- `Prefer: count=exact` adds the total to the `Content-Range` response header (`100-149/2341`). Use `count=estimated` on large lists.

### One row

To get one object instead of an array, ask for it:

```http
GET /rest/v1/company_detail?id=eq.0b6f3d2a-8c41-4e7b-9f10-2a3b4c5d6e7f
Accept-Profile: api_v1
Accept: application/vnd.pgrst.object+json
```

If no row (or more than one) matches, the answer is HTTP 406 with code `PGRST116`. A row you are not allowed to see looks exactly like a missing row.

## Calling an RPC

Every write is a POST to `/rest/v1/rpc/<name>` with the arguments as a JSON object. Argument names are the real parameter names (mostly `p_…`); leave out optional ones.

```http
POST /rest/v1/rpc/enroll
apikey: <publishable key>
Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9…
Content-Profile: api_v1
Content-Type: application/json

{
  "p_campaign_id": "9d4e2b71-0c3a-4f8e-b6a2-5e1f7c9d0a13",
  "p_company_ids": ["0b6f3d2a-8c41-4e7b-9f10-2a3b4c5d6e7f", "7c1e5a90-3d2b-4f6a-8e01-9b8c7d6e5f4a"]
}
```

What comes back depends on the RPC:

| RPC returns | Response body | Examples |
|---|---|---|
| An id | A JSON string: `"e4a1…"` | `upsert_company`, `pick_contact`, `draft_message`, `create_deal`, `maps_search` |
| A list of ids | A JSON array of strings | `enroll` |
| A count | A number: `3` | `queue_crawl`, `run_enricher`, `backfill_signal` |
| An object | A JSON object | `set_fields` (fact id per key), `update_workspace_settings` |
| Rows | A JSON array of rows | `segment_companies` (shaped like `companies`) |
| Nothing | Empty body (success status, usually 204 No Content) | `move_stage`, `approve_message`, `complete_task`, `archive` |

An RPC runs in one transaction: it either does everything or nothing. Errors are described in [Errors](./errors.md).

supabase-js works fine. Create the client with the option `db: { schema: 'api_v1' }` (it then sends the profile headers itself) and, if needed, `global: { headers: { 'x-workspace-id': '<workspace id>' } }`. Reads are `supabase.from('campaign_board').select('id,company_name,stage_key').eq('campaign_id', id)`, RPCs are `supabase.rpc('move_stage', { p_enrollment_id: id, p_stage_key: 'qualified' })`. Type the client with the generated `types/api_v1.ts` (see [Building on the API](./overview.md#generated-typescript-types)).

## Logins for people and tools

There is no sign-up and no invite flow in v1. Logins are created on the machine running the local Supabase, and the full procedure is on [Workspaces and access](../data-model/workspaces-access.md). In short:

| Login | How it is created |
|---|---|
| Owner (with a new workspace) | `scripts/create-workspace.sh <email> "<workspace name>" [pack]` |
| Worker | `scripts/create-worker.sh <workspace_id> <email>` |
| Member (a person) or integration (n8n, scripts) | Two manual steps: create the login in Studio (http://127.0.0.1:54323, Authentication, Add user, auto confirm), then add the membership in Studio's SQL editor |

```sql
insert into core.members (workspace_id, user_id, role)
values ('3f2a8c10-6b1d-4e0f-8a55-0c9e7d1b2a44', '<user id from Authentication>', 'integration');
```

Passwords need at least 12 characters. The new login then signs in with the password grant above and refreshes its token like any other.

n8n, scripts and other tools should use an **integration** login in one workspace: it reads every view and calls every client RPC, but not the owner-only ones, and it cannot own records or tasks (`owner_must_be_active_person`). Never give a tool the service role key. To switch a login off, set `deactivated_at` on its membership; from then on it gets `not_a_member` in that workspace.

## Realtime

To refresh lists without polling, subscribe to the private broadcast channel `workspace:<workspace_id>` with the same access token. Every timeline activity arrives there with its event name. Details: [Realtime](../events-automation/realtime.md).

## Good to know

:::tip
Studio is handy for checking what a call did, but it logs in as the database owner and bypasses every rule. Never use it to change data a client should change through RPCs.
:::

:::warning
Anonymous calls (only the `apikey`, no `Authorization`) can do nothing in `api_v1`. If you get `permission denied` errors on every call, check that the bearer token is sent and not expired.
:::

## Related

- [Building on the API](./overview.md)
- [Errors](./errors.md)
- [Building a UI: views and RPCs per step](./ui-daily-flow.md)
- [Workspaces and access](../data-model/workspaces-access.md)
