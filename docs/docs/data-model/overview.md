---
title: "Data model"
sidebar_position: 1
description: "How workspaces, companies, contacts, custom fields, facts and the do-not-contact list fit together."
---

# Data model

:::tip TL;DR
Everything lives in a workspace. Inside it you keep companies and the contacts you picked, describe them with your own fields, and every value is stored as a fact with its source. A do-not-contact list protects people who must not be emailed.
:::

## What this section covers

This section explains the records the rest of the platform works on. Campaigns, crawls, enrichers and emails all read and write these records.

| Part | What it is | Page |
|---|---|---|
| Workspace | One tenant: your agency, or one client of yours. Every row belongs to exactly one workspace. People and programs get in as members with a role (owner, member, integration, worker). | [Workspaces, members and access](workspaces-access.md) |
| Company | The organisation you want to reach. It has websites and listings (presences), an owner, notes, tasks and a primary contact. | [Companies and contacts](companies-contacts.md) |
| Contact | A person or a generic mailbox (such as `info@…`) at a company. A contact exists only after you pick it (or add it yourself, or someone fills in the website form), not for every email a crawl finds. | [Companies and contacts](companies-contacts.md) |
| Field and fact | Fields are your own data points (such as "Has webshop" or "Revenue"). Every value is a fact with a source. The source with the highest priority wins: manual > derived > registry > AI > crawl = form (the newer of those two wins). | [Fields and facts](fields-facts.md) |
| Do-not-contact | Email addresses, domains and phone numbers you must never write to. Drafting and sending check this list. | [Do-not-contact list](do-not-contact.md) |

## How the parts fit

```mermaid
flowchart TB
  W[Workspace] --> M[Members<br/>owner / member / integration / worker]
  W --> FD[Field definitions]
  W --> CO[Companies]
  W --> S[Do-not-contact list]
  CO --> P[Presences<br/>website, Maps listing, profiles]
  CO --> CT[Contacts<br/>only the ones you picked]
  CO -->|primary contact| CT
  FD -. describes .-> F[Facts<br/>value + source + page]
  F -->|winner per field| CO
  F -->|winner per field| CT
  CO --> E[Enrollments in campaigns]
  S -. blocks .-> MSG[Drafts and sends]
  E --> MSG
```

A typical life of a record:

1. A company comes in from a Maps search, the website form or your own import ([lead sources](../lead-sources/overview.md)). Imports and Maps results are matched to an existing company by tax number, registration number or website before a new one is created. The [website form](../lead-sources/website-form.md) matches only by website (or, without a website, by the company the contact already belongs to), and it creates the contact who filled it in.
2. A crawl, the company registry and an AI prompt add facts, such as the tax number, the CEO's name or "has a webshop" ([crawling and enrichment](../crawling-enrichment/overview.md)). Each fact remembers where it came from.
3. You correct a value by hand. A manual fact always beats the automatic ones, so the next crawl will not overwrite your correction.
4. You pick the right email from the crawl results. Now the company has a contact, and that contact is its primary contact.
5. You enroll the company in a [campaign](../campaigns/overview.md). Before any email is drafted or sent, the platform checks the do-not-contact list.

## Three rules that hold everywhere

- **You never write tables directly.** Every change is an RPC in the `api_v1` schema, and every read is a view in the same schema. See [Calling the API](../api/calling-the-api.md).
- **Niche data is configuration, not code.** "Webshop engine" or "Revenue" are field definitions that a [pack](../packs/overview.md) or you create. The core knows only a few built-in columns such as name, tax number and email.
- **Nothing crosses workspaces.** A company can never point to a contact, campaign or field of another workspace, and a member only ever sees the workspaces they belong to.

## Pages in this section

- [Workspaces, members and access](workspaces-access.md): tenants, roles, the `x-workspace-id` header, workspace settings, creating logins, erasing personal data.
- [Companies and contacts](companies-contacts.md): creating and finding companies, presences, picking contacts, primary contact, merges, archive, notes, tasks and owners.
- [Fields and facts](fields-facts.md): defining fields, writing values with a source, the winner rule, retracting a value, reserved keys.
- [Do-not-contact list](do-not-contact.md): suppressing an email, domain or phone number, and where the list is enforced.

## Related

- [Concepts](../concepts.md)
- [Campaigns](../campaigns/overview.md)
- [Events and automation](../events-automation/overview.md): every change in this section shows up on the timeline.
