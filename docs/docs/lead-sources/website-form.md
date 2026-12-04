---
title: "Website form"
sidebar_position: 3
description: "Send contact-form submissions from any website to the public ingest endpoint: key, settings, payload, responses and a ready-to-paste example."
---

# Website form

:::tip TL;DR
Point the contact form of your website at the public `ingest` endpoint with your workspace's ingest key; each submission becomes a company, a contact, a note with the message and (optionally) a lead in your inbound campaign.
:::

## When you need this

When people fill in a "contact us" or "request a quote" form on your site (or a client's site) and you want them in the CRM right away, without copying e-mails by hand. The owner sets it up once (key and campaign); the site owner pastes a few lines of HTML/JavaScript.

## How it works

```mermaid
flowchart LR
  B[Visitor's browser] -- POST JSON + x-ingest-key --> I[ingest edge function]
  I --> K{Key valid?<br/>under rate limit?}
  K -- no --> X[403 / 429]
  K -- yes --> C[Find or create company<br/>by website]
  C --> P[Find or create contact<br/>by e-mail]
  P --> G[Fill only empty values]
  G --> E[Enroll into ingest_campaign_id<br/>if set and active]
  E --> N[Message saved as a note]
  N --> OK["200 {ok: true}"]
```

The endpoint is a Supabase edge function. It needs no login: the **ingest key** in the `x-ingest-key` header tells it which workspace the submission belongs to. For each accepted submission it:

1. **Finds the company.** If the form sent a website, the company with that domain is reused. Without a website, the company of the contact with the same e-mail is reused. Otherwise a new company is created with `source` = `website form`.
2. **Finds the contact** by e-mail (case does not matter), or creates one with `source` = `website form`: kind `person` if a name was sent, `generic` otherwise. A contact that already belongs to another company is never moved.
3. **Fills only empty values.** Company name, contact name and phone are written only where the record has no value yet. A form can never overwrite data you already have, and its values are stored as `form` facts, the lowest priority (see [Fields and facts](../data-model/fields-facts.md)).
4. **Sets the primary contact**, but only on a company the form itself just created.
5. **Enrolls the company** into the campaign set in the workspace setting `ingest_campaign_id`, if that campaign exists and is `active`. The lead gets `source` = `website form`; rules sort it and the website is crawled if it never was (see [Lead sources](overview.md)). A company that is already a lead in that campaign is not enrolled again; its repeat submissions show up only as notes on the timeline.
6. **Saves the message** as a note on the company's [timeline](../events-automation/timeline.md).
7. **Answers `{"ok": true}`**, and nothing else: the answer never reveals whether the company or contact already existed.

Only the fields listed under [The payload](#the-payload) are read; anything else in the JSON (a campaign id, a tax number, hidden fields) is ignored. Each accepted submission is logged and counts towards the rate limit.

## Configure it

### 1. Create the ingest key (owner)

```http
POST /rest/v1/rpc/rotate_ingest_key
Content-Profile: api_v1
Content-Type: application/json

{}
```

Returns the new key, once:

```json
"4b8f0e2a9c1d47e6b3a5f7c9d2e1a0b84b8f0e2a9c1d47e6b3a5f7c9d2e1a0b8"
```

Only a hash of it is stored, so you cannot read it back later. Calling `rotate_ingest_key` again creates a new key and the old one stops working immediately (update every site that uses it). Only an owner can call it; others get `forbidden`.

### 2. Choose the campaign and the rate limit (owner)

```http
POST /rest/v1/rpc/update_workspace_settings
Content-Profile: api_v1
Content-Type: application/json

{
  "p_values": {
    "ingest_campaign_id": "3f1c9a2e-5b7d-4e8a-9c21-6d0f4b8a7e15",
    "ingest_per_minute": 30
  }
}
```

| Key | Meaning | Default |
|---|---|---|
| `ingest_campaign_id` | The campaign every form submission joins. It must be a campaign of this workspace (`campaign_not_found` otherwise). Send `null` to stop enrolling. | none: companies and contacts are created, no lead |
| `ingest_per_minute` | How many submissions the whole workspace accepts per minute (1–99999). | `30` |

The call returns the workspace settings (without the key). Other workspace settings are described in [Workspaces and access](../data-model/workspaces-access.md). A wrong type or unknown key gives `invalid_workspace_settings`.

### The payload

```json
{
  "company": {
    "name": "Example Shop Kft.",
    "website": "https://exampleshop.hu"
  },
  "contact": {
    "email": "anna@exampleshop.hu",
    "full_name": "Anna Kovács",
    "phone_e164": "+36301234567"
  },
  "message": "We would like a quote for a new webshop design."
}
```

| Key | Meaning | Required |
|---|---|---|
| `contact.email` | The visitor's e-mail. Must be a valid address. | yes |
| `contact.full_name` | The visitor's name. Makes the contact a `person`. | no |
| `contact.phone_e164` | Phone in international format (`+36301234567`). Any other format is refused. | no |
| `company.name` | Company name. | no |
| `company.website` | Company website; any form (`exampleshop.hu`, `https://www.exampleshop.hu/contact`) is reduced to the domain. Used to find the company. | no |
| `message` | Free text, at most 5,000 characters. Saved as a note. | no |

The whole body may be at most 16 KB.

## Do it with the API

The endpoint is `POST <your Supabase URL>/functions/v1/ingest`. On the local stack (the only setup v1 documents) that is `http://127.0.0.1:54321/functions/v1/ingest`. On a hosted Supabase project it would be `https://<project-ref>.supabase.co/functions/v1/ingest`.

```http
POST /functions/v1/ingest
Content-Type: application/json
x-ingest-key: 4b8f0e2a9c1d47e6b3a5f7c9d2e1a0b84b8f0e2a9c1d47e6b3a5f7c9d2e1a0b8

{
  "company": { "name": "Example Shop Kft.", "website": "https://exampleshop.hu" },
  "contact": { "email": "anna@exampleshop.hu", "full_name": "Anna Kovács" },
  "message": "We would like a quote."
}
```

No `apikey` or `Authorization` header is needed, and the endpoint allows calls from any origin (CORS), so a browser can call it directly.

### Responses

| Status | Body | Meaning |
|---|---|---|
| 200 | `{"ok": true}` | Accepted. |
| 400 | `{"error": "invalid_json"}` | The body is not a JSON object. |
| 400 | `{"error": "contact_email_required"}` | `contact.email` is missing or not an e-mail address. |
| 400 | `{"error": "message_too_long"}` | `message` is over 5,000 characters. |
| 400 | `{"error": "invalid_field_value"}` | A value that is about to be written has the wrong format: `phone_e164` not in `+…` format, or a blank name. Values are only checked when they are written, so for a contact that already has a phone (or a company that already has a name) a bad value is ignored and the answer is still 200. |
| 400 | `{"error": "invalid_domain"}` | `company.website` is not a public domain (e.g. `localhost`, an IP address). |
| 403 | `{"error": "invalid_ingest_key"}` | The `x-ingest-key` header is missing or wrong (or the key was rotated). |
| 405 | `{"error": "method_not_allowed"}` | Only `POST` (and the browser's `OPTIONS` pre-check) is accepted. |
| 413 | `{"error": "payload_too_large"}` | The body is over 16 KB. |
| 429 | `{"error": "rate_limited"}` | The workspace reached `ingest_per_minute`; try again in a minute. |
| 500 | `{"error": "internal_error"}` | Something unexpected; nothing was saved. |

A refused submission saves nothing.

### A form you can paste

A complete HTML form with a small script. Replace the endpoint URL and the key:

```html
<form id="contact-form">
  <input name="full_name" placeholder="Your name">
  <input name="email" type="email" placeholder="E-mail" required>
  <input name="phone" placeholder="+36 30 123 4567">
  <input name="company" placeholder="Company">
  <input name="website" placeholder="Website">
  <textarea name="message" maxlength="5000" placeholder="How can we help?"></textarea>
  <button type="submit">Send</button>
  <p id="contact-status"></p>
</form>

<script>
  // e.g. https://<project-ref>.supabase.co/functions/v1/ingest
  const INGEST_URL = "https://YOUR-SUPABASE-HOST/functions/v1/ingest";
  const INGEST_KEY = "YOUR-INGEST-KEY";

  document.getElementById("contact-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.target);
    const value = (name) => (form.get(name) || "").trim() || undefined;
    const phone = value("phone") ? value("phone").replace(/[\s().\-\/]/g, "") : undefined;
    // a "website" without a dot cannot be a domain: leave it out instead of failing the whole form
    const website = value("website") && value("website").includes(".") ? value("website") : undefined;
    const status = document.getElementById("contact-status");

    const response = await fetch(INGEST_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-ingest-key": INGEST_KEY },
      body: JSON.stringify({
        company: { name: value("company"), website },
        contact: { email: value("email"), full_name: value("full_name"), phone_e164: phone },
        message: value("message"),
      }),
    });
    const body = await response.json().catch(() => ({}));
    const messages = {
      contact_email_required: "Please enter a valid e-mail address.",
      invalid_field_value: "Please enter the phone number in international format, e.g. +36 30 123 4567.",
      invalid_domain: "Please check the website address (e.g. example.com).",
      message_too_long: "Your message is too long (max. 5,000 characters).",
      rate_limited: "Too many requests, please try again in a minute.",
    };
    status.textContent = response.ok
      ? "Thank you, we will be in touch."
      : messages[body.error] || "Sorry, something went wrong. Please try again later.";
  });
</script>
```

The script drops empty fields (`undefined` is left out of the JSON), so a visitor who leaves the phone empty does not trigger a format error. A phone typed without a country code (`06 30 …`) is still refused; either ask for the `+36…` form or leave the phone out.

To try it from a terminal:

```bash
curl -i -X POST http://127.0.0.1:54321/functions/v1/ingest \
  -H 'Content-Type: application/json' \
  -H 'x-ingest-key: YOUR-INGEST-KEY' \
  -d '{"contact": {"email": "test@example.test"}, "message": "Test"}'
```

### See what arrived

Form leads are on the board of the inbound campaign:

```http
GET /rest/v1/campaign_board?campaign_id=eq.3f1c9a2e-5b7d-4e8a-9c21-6d0f4b8a7e15&source=eq.website%20form&order=created_at.desc
Accept-Profile: api_v1
```

New companies and contacts carry `source` = `website form` in the `companies` and `contacts` views; the message is a `note` on the company's [timeline](../events-automation/timeline.md). The submission log itself is not readable through the API.

## Good to know

:::warning
The ingest key sits in your website's HTML, so anyone can read it. That is expected: it can only create leads in your workspace, nothing else, and the rate limit caps abuse. If spam starts arriving, rotate the key and lower `ingest_per_minute`.
:::

:::warning
The campaign in `ingest_campaign_id` must be `active`. While it is paused or finished, submissions are still accepted and companies and contacts are created, but no lead is made, silently.
:::

:::warning
The platform currently runs on a local Supabase stack only (no cloud deploy guide yet). A public website can only reach the endpoint once your Supabase instance is reachable from the internet.
:::

- The rate limit is per workspace, not per visitor: with the default of 30, the 31st submission within a minute from anyone is refused.
- A form never overwrites anything. If a known customer sends a new name or phone, the old values stay; the new message is still saved as a note.
- If the e-mail belongs to a contact of another company and the form names a new website, the new company is created, but the contact stays with its old company and the note goes only to the new company.
- The form does not check the [do-not-contact](../data-model/do-not-contact.md) list: a suppressed address is still recorded. Suppressions are enforced later, when anything would be sent to it.

## Related

- [Lead sources](overview.md)
- [Workspaces and access](../data-model/workspaces-access.md)
- [Campaigns](../campaigns/campaigns.md)
- [Timeline](../events-automation/timeline.md)
- [Calling the API](../api/calling-the-api.md)
