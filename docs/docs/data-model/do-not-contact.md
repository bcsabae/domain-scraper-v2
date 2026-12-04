---
title: "Do-not-contact list"
sidebar_position: 5
description: "Suppress an email address, a whole domain or a phone number, and see where the platform refuses to draft or send because of it."
---

# Do-not-contact list

:::tip TL;DR
Add an email, domain or phone number with `add_suppression` and the platform will not draft, approve, schedule or send an email to it. Only an owner can lift an entry again.
:::

## When you need this

- Someone replies "please don't write to me again": suppress their email address.
- A company asks to be left alone, or you never want to reach a competitor or an existing client: suppress their domain.
- You erase a person's data on request and want to make sure a later crawl or import does not lead to another email: erase with `p_suppress: true` (see [Workspaces, members and access](workspaces-access.md)).

## How it works

Each entry has a `kind`, a `value` and an optional `reason`. Values are stored normalised, once per workspace.

| `kind` | Example input | Stored as | Blocks |
|---|---|---|---|
| `email` | `Anna@Festekpont-Demo.hu` | `anna@festekpont-demo.hu` | Exactly this address |
| `domain` | `https://www.Spam-demo.hu/x` | `spam-demo.hu` | Every address `@spam-demo.hu` and `@any.sub.spam-demo.hu`, and every recipient at a company whose website is that domain or a subdomain of it, even a Gmail address |
| `phone` | `+36301234567` | `+36301234567` | Recipients whose contact has this phone number |

The domain rule reads the company's websites too. If `festekpont-demo.hu` is suppressed and the company's primary contact is `boss@gmail.com`, the email is still blocked.

### Where it is enforced

```mermaid
flowchart LR
  E[Enrollment] --> D[Draft]
  D --> A[Approve / Gmail draft / send now / schedule]
  A --> J[Send job handed to the worker]
  S[(Do-not-contact list)] -. checked .-> D
  S -. checked .-> A
  S -. checked .-> J
```

| Step | What happens to a suppressed recipient |
|---|---|
| Enrolling in a campaign | Not checked. The lead can be enrolled, crawled and enriched; it just cannot be emailed. |
| `draft_message` | Refused with `recipient_suppressed` |
| Automatic follow-ups (sequence steps, every 5 minutes) | No draft; a `todo` task is created instead with the note `recipient_suppressed`, so a person sees why the step stopped |
| `approve_message`, `create_gmail_draft`, `send_now`, `schedule_message` | Refused with `recipient_suppressed`. This also catches drafts written before the entry was added. |
| The worker claiming a send job | The job is not handed out; it is marked `failed` with `last_error` = `recipient_suppressed` (visible in the `jobs` view), and the message's status becomes `failed` (visible in the `inbox` view). This catches scheduled emails and Gmail-draft requests whose recipient was suppressed after approval. |

The check uses the recipient address, the contact's phone and the company's websites at that moment. Lifting an entry makes the same calls work again.

What the list does not do:

- It does not stop crawls, enrichers, imports or the website form. A suppressed person can still arrive as a lead or a contact.
- It does not cancel or delete existing drafts; they just cannot go out.
- It cannot stop an email you send yourself from Gmail outside the platform (for example a Gmail draft created before the entry). `mark_sent` records a manual send and is not checked.
- Nothing adds entries automatically from replies; you add them, or `erase_*` does with `p_suppress`.

## Configure it

An entry, as you send it and as the `suppressions` view shows it:

```json
{
  "p_kind": "domain",
  "p_value": "https://www.spam-demo.hu/",
  "p_reason": "asked not to be contacted, 2026-12-04"
}
```

```json
{
  "id": "8f7e6d5c-4b3a-4291-8f7e-6d5c4b3a2918",
  "kind": "domain",
  "value": "spam-demo.hu",
  "reason": "asked not to be contacted, 2026-12-04",
  "created_at": "2026-12-04T10:02:11Z"
}
```

| Key | Meaning | Default |
|---|---|---|
| `p_kind` | `email`, `domain` or `phone` | required |
| `p_value` | An email address; a domain or URL (scheme, `www.` and path are dropped); a phone in E.164 format | required |
| `p_reason` | Free text: why, and who asked. `erase_*` uses `erased`. | `null` |

## Do it with the API

### Add an entry (owner, member or integration)

```http
POST /rest/v1/rpc/add_suppression
Content-Profile: api_v1
Content-Type: application/json

{ "p_kind": "email", "p_value": "anna@festekpont-demo.hu", "p_reason": "replied: unsubscribe" }
```

Returns the entry id. Adding an existing entry again returns the same id and replaces the reason if you send a new one. Error: `invalid_suppression` (the value is not a valid email, domain or E.164 phone for its kind).

### List entries

```http
GET /rest/v1/suppressions?order=created_at.desc
Accept-Profile: api_v1
```

To check one address before you import it, ask for the email itself and for its domain and every parent domain in one call. For `anna@shop.festekpont-demo.hu`:

```http
GET /rest/v1/suppressions?or=(and(kind.eq.email,value.eq.anna@shop.festekpont-demo.hu),and(kind.eq.domain,value.in.(shop.festekpont-demo.hu,festekpont-demo.hu,hu)))
Accept-Profile: api_v1
```

Any row means the address is blocked. Do the same domain check for the company's website domain, because a domain entry also blocks every recipient at a company whose website is under it.

### Lift an entry (owner only)

```http
POST /rest/v1/rpc/remove_suppression
Content-Profile: api_v1
Content-Type: application/json

{ "p_id": "8f7e6d5c-4b3a-4291-8f7e-6d5c4b3a2918" }
```

Errors: `forbidden` (members and integrations may add but never lift), `suppression_not_found`.

### Erase and suppress

```http
POST /rest/v1/rpc/erase_contact
Content-Profile: api_v1
Content-Type: application/json

{ "p_contact_id": "c4b3a291-7e6d-4c5b-9a8f-0e1d2c3b4a59", "p_suppress": true }
```

Every erased email address becomes an `email` entry with the reason `erased`. `erase_contact` does not remove the company's crawl results, which may still contain the address the crawl found on the website (see [Workspaces, members and access](workspaces-access.md)). `erase_company` does the same for all contacts of the company. Neither suppresses the domain; add a `domain` entry yourself if the whole company asked.

## Good to know

:::warning
A domain entry is broad: suppressing `gmail.com` blocks every Gmail recipient in the workspace. Suppress personal addresses one by one.
:::

:::tip
Write who asked and when into `reason`. It is the only record of why the entry exists, and the owner who might lift it later will need it.
:::

- The list is per workspace. An integrator running several client workspaces keeps a separate list in each.
- In n8n, a simple flow is: on `message.received` (see [Webhooks](../events-automation/webhooks.md)), if the reply asks to stop, call `add_suppression` with the sender's address.
- Error codes are listed in [Errors](../api/errors.md).

## Related

- [Mailboxes and sending](../outreach/mailboxes-sending.md)
- [Templates and sequences](../outreach/templates-sequences.md)
- [Replies and follow-ups](../outreach/replies-follow-ups.md)
- [Workspaces, members and access](workspaces-access.md)
- [Companies and contacts](companies-contacts.md)
