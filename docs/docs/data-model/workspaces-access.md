---
title: "Workspaces, members and access"
sidebar_position: 2
description: "A workspace is one tenant. Members get in with a role (owner, member, integration, worker); this page covers roles, settings, logins and erasure."
---

# Workspaces, members and access

:::tip TL;DR
A workspace is one tenant: all its data is invisible to everyone else. Logins become members of a workspace with a role, and the role decides which API calls they may make.
:::

## When you need this

- **A business owner** setting up for themselves creates one workspace, signs in as its owner and later adds a worker login for the background jobs.
- **An integrator** running the platform for several clients creates one workspace per client. If one login belongs to several workspaces, every call names the workspace in the `x-workspace-id` header.
- **Anyone handling a deletion request** (for example under GDPR) uses the owner-only erase calls at the end of this page.

## How it works

Every row in the database (company, contact, campaign, field, job, message, ...) carries the id of its workspace. Row-level security only shows the rows of workspaces you are an active member of, and every RPC works in exactly one workspace. A row can never point to a row of another workspace.

```mermaid
flowchart LR
  U1[Login: owner@agency] -->|owner| W1[Workspace: Client A]
  U1 -->|owner| W2[Workspace: Client B]
  U2[Login: n8n@agency] -->|integration| W1
  U3[Login: worker-a@agency] -->|worker| W1
  U4[Login: worker-b@agency] -->|worker| W2
```

### Roles

| Role | Meant for | Reads views | Client RPCs (CRM, campaigns, config) | Owner-only RPCs | Worker RPCs | Can own records |
|---|---|---|---|---|---|---|
| `owner` | The person responsible for the workspace | Yes | Yes | Yes | No | Yes |
| `member` | A colleague doing daily work | Yes | Yes | No | No | Yes |
| `integration` | n8n, scripts, your own backend | Yes | Yes | No | No | No |
| `worker` | The background worker (Python, runs in Docker) | No, it reads nothing | No | No | Yes | No |

**Owner-only RPCs:** `update_workspace_settings`, `rotate_ingest_key`, `start_mailbox_connect`, `store_secret`, `erase_company`, `erase_contact`, `remove_suppression`. In addition, only an owner may set or change secret references on a scrape profile, or change the secret or the URL of a webhook that has a secret. Members and integrations can still create plain webhooks.

**Worker RPCs** (`claim_jobs`, `renew_job`, `release_job`, `complete_job`, `fail_job`, `save_crawl_run`, `save_registry_result`, `save_messages`, `sync_relevance`, `read_secret`) refuse every other role, and the worker is refused by every client RPC. See [Jobs and the worker](../events-automation/jobs-worker.md).

"Can own records" means the login can be set as `owner_id` of a company, enrollment, deal or task. Only active owners and members can; anything else fails with `owner_must_be_active_person`.

A member is never deleted, only deactivated. A deactivated membership is ignored everywhere: the login no longer sees that workspace's rows. If it was the login's only membership, every call fails with `not_a_member`; if the login has other active memberships, calls without a header go to the remaining workspace (or fail with `workspace_ambiguous` if several remain). Old records keep pointing to the deactivated user.

### Which workspace a call works in

| Situation | What happens |
|---|---|
| The login belongs to one workspace | That workspace is used. The header is optional. |
| The login belongs to several workspaces and sends `x-workspace-id: <uuid>` | That workspace is used, if the login is an active member of it. |
| Several workspaces, no header | The call fails with `workspace_ambiguous`. |
| The header names a workspace the login is not an active member of | The call fails with `not_a_member`. |
| The header is not a valid UUID | The call fails with `invalid_workspace_header`. |

The same rules apply to reads: every view shows only the selected workspace, so a login in several workspaces sends the header on reads too. The one exception is the `workspaces` view, which lists every workspace of the login so you can choose. A read without the header may return an empty list instead of `workspace_ambiguous` when there are no rows to show, so always send it. Realtime topics and crawl files are addressed by workspace id and stay readable for every workspace the login belongs to. The headers themselves are explained in [Calling the API](../api/calling-the-api.md).

## Configure it

Workspace settings are one JSON object. Only an owner changes it, through `update_workspace_settings`.

```json
{
  "recrawl_after_days": 90,
  "ingest_per_minute": 30,
  "ingest_campaign_id": "0b6f3a2e-5c1d-4e8a-9f27-3d4c5b6a7e81",
  "packs": { "hu-webshop": 1 }
}
```

| Key | Meaning | Default |
|---|---|---|
| `recrawl_after_days` | Websites whose latest finished crawl is older than this many days, and websites that were never crawled, are queued for a crawl by a nightly pg_cron schedule (03:17 database time, UTC by default). Archived and merged companies are skipped. 1 to 9999. | not set: no automatic recrawls |
| `ingest_per_minute` | Rate limit of the public website form for this workspace, submissions per minute. 1 to 99999. | 30 |
| `ingest_campaign_id` | The campaign that leads from the website form are enrolled in. It must be an existing campaign of this workspace, and it must be active and not archived to accept leads. See [Website form](../lead-sources/website-form.md). | not set: the form accepts nothing |
| `packs` | Which [packs](../packs/overview.md) and versions are installed. Pack installers write it; new keys are merged into what is there. It cannot be removed (`null` fails with `invalid_workspace_settings`). | `{}` |

Rules:

- No other keys are accepted (`invalid_workspace_settings`), and each value must have the right type and range.
- The call merges: keys you leave out stay as they are. Send a key with `null` to remove it (not possible for `packs`):

```json
{ "p_values": { "recrawl_after_days": null } }
```
- The form key's hash is kept in the settings too, but it is never shown and cannot be set here. Use `rotate_ingest_key` (see [Website form](../lead-sources/website-form.md)).

:::warning
Turning on `recrawl_after_days` also queues every website that was never crawled, for every non-archived company, at the next 03:17 run. After a large import that can be a very large batch of crawl jobs. Crawl or archive what you need first, or set it when the worker can handle the load.
:::

### First-time setup order

1. Create the workspace and its owner login (`create-workspace.sh`, optionally with a pack).
2. Install a pack if you did not pass one (see [Packs](../packs/overview.md)).
3. Create the worker login (`create-worker.sh`) and start the worker.
4. Create an integration login for n8n or your scripts, if you use them.
5. Set the workspace settings (`ingest_campaign_id` once the form campaign exists, then `recrawl_after_days`).

:::note
There is no data-retention setting. An automatic retention purge was built and then removed at the owner's request. Personal data stays until you erase it (see below).
:::

## Do it with the API

### List your workspaces

```http
GET /rest/v1/workspaces?select=id,name,role,settings
Accept-Profile: api_v1
```

```json
[
  {
    "id": "5a1c9e7b-2f4d-4b8a-a6e3-1d2c3b4a5f60",
    "name": "My agency",
    "role": "owner",
    "settings": { "packs": { "hu-webshop": 1 }, "recrawl_after_days": 90 }
  }
]
```

`workspaces` has `id`, `name`, `role` (your role), `settings` (without the form key hash), `created_at` and `updated_at`.

### List members

```http
GET /rest/v1/members?select=user_id,email,role,deactivated_at&order=created_at
Accept-Profile: api_v1
```

`members` has `workspace_id`, `user_id`, `email`, `role`, `deactivated_at` and `created_at`. It shows the members of the selected workspace only (send `x-workspace-id` when your login is in several). Use `user_id` when you assign an owner or a task.

### Change settings (owner)

```http
POST /rest/v1/rpc/update_workspace_settings
Content-Profile: api_v1
Content-Type: application/json

{ "p_values": { "recrawl_after_days": 90, "ingest_campaign_id": "0b6f3a2e-5c1d-4e8a-9f27-3d4c5b6a7e81" } }
```

It returns the new settings object. Errors: `forbidden` (not an owner), `invalid_workspace_settings` (unknown key or wrong type), `campaign_not_found` (the form campaign does not exist in this workspace).

### Create logins and workspaces

There is no sign-up and no invite flow in v1. Self sign-up is off. Logins are created by the person running the installation, on the machine where the local Supabase runs. Run the scripts from the `v2/` folder after `npx supabase start`; they need Docker, the Supabase CLI (through `npx`), `python3` and `curl`:

```bash
# a new workspace, its owner login, and optionally a pack
scripts/create-workspace.sh owner@agency.example "Client A" hu-webshop

# a worker login for an existing workspace
scripts/create-worker.sh 5a1c9e7b-2f4d-4b8a-a6e3-1d2c3b4a5f60 worker-a@agency.example
```

Both scripts ask for a password (at least 12 characters; the minimum comes from the Supabase Auth configuration), create a confirmed login in Supabase Auth and add it as a member. `create-workspace.sh` prints the owner's user id and the new workspace id. `create-worker.sh` prints what to put in the worker's `.env`: `WORKER_EMAIL`, `WORKER_PASSWORD` (the password you typed) and `WORKSPACE_ID`.

:::warning
`create-worker.sh` creates the login first and adds the membership second. If the workspace id is wrong, the login is left behind without a membership, and running the script again with the same email fails because the email already exists. Add the membership by hand (below) for that login, or use another email.
:::

There is no script for `member` or `integration` logins yet. Open Supabase Studio at http://127.0.0.1:54323, create the login under Authentication, Add user (with "auto confirm"), then add the membership in Studio's SQL editor:

```sql
insert into core.members (workspace_id, user_id, role)
values ('5a1c9e7b-2f4d-4b8a-a6e3-1d2c3b4a5f60', '<user id from Authentication>', 'integration');
```

To deactivate a member, set `deactivated_at = now()` on that row the same way:

```sql
update core.members set deactivated_at = now()
where workspace_id = '5a1c9e7b-2f4d-4b8a-a6e3-1d2c3b4a5f60' and user_id = '<user id>';
```

Nobody, not even an owner, can change memberships through the API; it is always this manual step.

:::warning
- Double-check the workspace id and the role before you run the insert. A row with role `owner` gives that login every owner power, including erasing data and lifting do-not-contact entries.
- Never deactivate the last active owner of a workspace: nobody could then change settings, connect Gmail or erase data.
- Deleting a login in Studio fails while it still has a membership. Deactivate the membership instead of deleting the login.
:::

The new login signs in with its email and password through Supabase Auth and refreshes its access token the same way any client does; see [Calling the API](../api/calling-the-api.md).

### Erase a company or a contact (owner)

For deletion requests. This deletes data for good; it is not the same as archiving.

```http
POST /rest/v1/rpc/erase_company
Content-Profile: api_v1
Content-Type: application/json

{ "p_company_id": "9d2e4f6a-1b3c-4d5e-8f70-a1b2c3d4e5f6", "p_suppress": true }
```

```http
POST /rest/v1/rpc/erase_contact
Content-Profile: api_v1
Content-Type: application/json

{ "p_contact_id": "c4b3a291-7e6d-4c5b-9a8f-0e1d2c3b4a59", "p_suppress": true }
```

What they remove:

| Call | Deletes |
|---|---|
| `erase_company` | The company and every company merged into it, with their contacts, presences, facts, enrollments, deals, messages, tasks, notes and timeline entries, and their crawl results (the crawl runs go with the websites; the crawl files in Storage are removed by a background job). Also jobs (any status) and website-form submissions that mention the company or contact ids, the contacts' emails or the company's domains. |
| `erase_contact` | The contact and every contact merged into it, with their facts, their own presences, every enrollment that names the contact (with its messages and history), tasks and timeline entries; jobs and form submissions that mention the contact id or email. The company stays; if this was its primary contact, the company has none afterwards. **Crawl data is not removed:** the company's crawl results (`crawl_runs` extracts) and the crawl files in Storage still contain the email the crawl found on the website. |

With `p_suppress: true` every erased email address is first put on the [do-not-contact list](do-not-contact.md) with the reason `erased`, so a later crawl or import cannot lead to another email. Only the email addresses are suppressed, not the domain or phone. Without it (`false`, the default), no suppression entry is kept.

:::warning
For a deletion request about a person whose address appears on the company's website, `erase_contact` is not enough: the email stays in the company's crawl results. Use `erase_company` if the whole company may go; otherwise the old crawl results keep the address.
:::

:::warning
Jobs and form submissions are matched by a case-insensitive text search for the ids, emails and domains. A short domain can also match unrelated ones (`shop.hu` is found inside `myshop.hu`), so a few unrelated job records may be deleted with it.
:::

Errors: `forbidden` (not an owner), `company_not_found`, `contact_not_found`.

## Good to know

:::tip
An integrator can use one owner login for several client workspaces: send `x-workspace-id` on every call, and reads and writes both stay inside that client. Workers still need their own login per workspace (a worker serves one workspace). Separate n8n logins per client are optional; they help mainly by making a flow that forgets the header fail with `workspace_ambiguous` less often, and by letting you deactivate one client's access without touching the others.
:::

:::warning
Erasing is final and cascades. A deal of an erased company disappears with it. If you only want a record out of the way, use `archive` instead (see [Companies and contacts](companies-contacts.md)).
:::

:::warning
Keep the worker login a `worker`, never an `owner` or `integration`. The worker role is the one that may claim jobs and read the secrets its jobs need, and it cannot read or change your CRM data through the views.
:::

- Only local Supabase is covered for now; there is no cloud deployment guide yet.
- Connecting Gmail (`start_mailbox_connect`) is an owner step; see [Mailboxes and sending](../outreach/mailboxes-sending.md).
- Error codes and HTTP statuses are listed in [Errors](../api/errors.md).

## Related

- [Calling the API](../api/calling-the-api.md)
- [Jobs and the worker](../events-automation/jobs-worker.md)
- [Website form](../lead-sources/website-form.md)
- [Packs](../packs/overview.md)
- [Do-not-contact list](do-not-contact.md)
