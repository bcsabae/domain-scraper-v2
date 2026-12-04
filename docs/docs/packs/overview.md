---
title: "Packs"
sidebar_position: 1
description: "Ready-made configuration for a niche: what a pack contains, how it installs through the public API, and how it relates to core and worker code."
---

# Packs

:::tip TL;DR
A pack is a ready-made configuration for one niche (fields, signals, a scrape profile, enrichers and pipelines) that you install into a workspace in one step instead of building it call by call. Install `hu-webshop` to see a complete one, or write your own.
:::

## When you need this

- **You set up a new workspace** (for yourself or for a client) and the niche already has a pack: install it and you get the whole configuration at once.
- **You serve several clients in the same niche**: put the configuration in a pack once and install it into every client's workspace. Improvements reach each workspace when you re-apply the pack.
- **You start a new niche**: read [the hu-webshop pack](./hu-webshop.md) as a worked example, then [write your own](./writing-a-pack.md).

You never need a pack. Everything it does can also be done with the same API calls by hand. A pack is just those calls written down, tested and repeatable.

## How it works

A pack is a folder in the repository (`v2/packs/<name>/`) with a `seed.sql` file. The file calls the public `api_v1` configuration RPCs (`define_field`, `save_signal`, `save_scrape_profile`, `save_enricher`, `save_pipeline`, `update_workspace_settings`) as the workspace owner. So a pack obeys exactly the same validation and permissions as any API client; it has no back door into the database.

```mermaid
flowchart LR
  P[packs/hu-webshop/seed.sql] -->|packs/install.sh| R[api_v1 RPCs<br/>as the owner]
  R --> F[Fields]
  R --> S[Signals]
  R --> SP[Default scrape profile]
  R --> E[Enrichers]
  R --> PL[Pipelines + stages]
  R --> V[settings.packs = version]
  C[Campaign] -->|picks| PL
  C -->|picks| SP2[Scrape profile]
  C -->|adds| QR[Qualification rules]
  C -->|uses| T[Templates]
```

The whole seed runs in one database transaction: if any step is refused, nothing is installed.

### Core, packs, worker plugins and customer data

| Layer | Where it lives | What it holds | How it changes |
|---|---|---|---|
| **Core** | Database migrations, worker image, edge functions | Generic CRM behaviour. No niche words (no country, no industry) | A new release |
| **Pack** | `v2/packs/<name>/seed.sql` | Configuration rows for one niche: fields, signals, scrape profile, enrichers, pipelines | Edit the seed, re-apply it |
| **Worker plugins and pack checks** | Worker code, grouped by pack | Niche crawl checks (e.g. `hu.company_info`, `hu.phones`, `webshop.engine`) and providers (e.g. `hu_beszamolo` registry lookup) | Code change and a new worker release |
| **Customer data** | The customer's own database only | Companies, contacts, campaigns, messages, templates | Daily work through the API; never in the repository |

A pack's seed can only *use* the checks and providers the running worker already has. It can switch on `webshop.engine` in a scrape profile or point an enricher at `hu_beszamolo`, but a brand-new check or provider is worker code (see [Writing your own pack](./writing-a-pack.md)).

### Workspace-wide versus picked by a campaign

| Part | Scope | Who decides |
|---|---|---|
| Company fields | Workspace-wide | Pack (or you) |
| Signals | Workspace-wide: every crawl evaluates every enabled signal | Pack |
| Enrichers (registry, AI, Maps) | Workspace-wide: triggered enrichers run for every company that matches | Pack |
| Default scrape profile | Workspace-wide base layer | Pack |
| Pipeline | Per campaign: the campaign picks one | Campaign |
| Scrape profile on top of the default | Per campaign (optional) | Campaign |
| Templates and sequence | Per campaign | You (not in packs) |
| Qualification rules | Per campaign | You (packs document a typical set) |

So installing a pack does not change any campaign; it gives your campaigns something to pick. Two packs in one workspace share one set of fields, signals and enrichers.

## Configure it

The only trace a pack leaves outside its own rows is the version recorded in the workspace settings:

```json
{
  "packs": {
    "hu-webshop": 1
  }
}
```

| Key | Meaning |
|---|---|
| `packs` | Object: pack name → installed version (integer, at least 1). Written by the last step of a seed through `update_workspace_settings`, which only the owner may call |

Read it back from the `workspaces` view:

```http
GET /rest/v1/workspaces?select=id,name,settings
Accept-Profile: api_v1
```

## Install a pack

Packs are installed with a shell script on the machine that runs the local Supabase stack (not over HTTP). To do the same over HTTP, make the seed's RPC calls yourself as the owner; the [hu-webshop page](./hu-webshop.md) lists them in order with a full example request.

```bash
# a new login + workspace + pack in one go (asks for the password)
scripts/create-workspace.sh owner@example.com "Client Kft" hu-webshop

# or install into an existing workspace
packs/install.sh hu-webshop <workspace_id> <owner_user_id>
```

Re-applying a pack updates the same rows **by name** (signals, enrichers, scrape profiles and pipelines are matched by `name`; fields by entity + key + type). It never creates duplicates.

`create-workspace.sh` is not all-or-nothing: the login and the workspace are created first, then the pack. If the pack install fails, you keep the login and an empty workspace, and the script stops before printing their ids. Sign in as that owner, read the id with `GET /rest/v1/workspaces?select=id,name` (`Accept-Profile: api_v1`), fix the cause and run `packs/install.sh <pack> <workspace_id> <owner_user_id>`.

## Good to know

:::warning
Packs install only on the local Supabase stack for now. `packs/install.sh` runs the seed through the local database container; installing into a cloud database is not supported yet (there is no cloud deploy guide). On a hosted database, make the same RPC calls over HTTP instead (they are listed on the [hu-webshop page](./hu-webshop.md)).
:::

:::warning
Re-applying a pack resets every key the pack sends on the rows it owns (same name). Keys the pack does not send survive: for example a signal you disabled stays disabled (the seed does not send `enabled`), and a `condition` you added to an enricher stays, but an enricher you switched to `"trigger": "manual"` goes back to the pack's trigger. A pipeline is replaced stage by stage, so a stage you added yourself is removed, and if leads sit in it the whole install fails with `stage_in_use`. Put lasting changes into the pack, or rename the row you want to keep.
:::

:::warning
Two packs in one workspace collide by name: both may save a scrape profile called `default` (and each marks its own as the default), a pipeline called `Outreach` (the second one rewrites the first one's stages, or fails with `stage_in_use`), and a field key used with another type fails with `field_key_taken`. Prefix row names per pack, or install one pack per workspace.
:::

:::note
Email templates are never part of a pack: they are the owner's own texts. Qualification rules belong to a campaign, so a pack only documents a typical set.
:::

## Related

- [The hu-webshop pack](./hu-webshop.md): a complete real pack, walked through
- [Writing your own pack](./writing-a-pack.md)
- [Fields and facts](../data-model/fields-facts.md), [Signals](../crawling-enrichment/signals.md), [Scrape profiles](../crawling-enrichment/scrape-profiles.md), [Enrichers](../crawling-enrichment/enrichers.md), [Pipelines and stages](../campaigns/pipelines-stages.md)
- [Calling the API](../api/calling-the-api.md)
