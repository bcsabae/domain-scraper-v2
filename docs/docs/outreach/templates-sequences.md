---
title: "Templates and sequences"
sidebar_position: 2
description: "Versioned email templates with placeholders, a campaign's sequence of email and call steps, and drafting a message from them."
---

# Templates and sequences

:::tip TL;DR
A template is a versioned email text with `{{placeholders}}`; a sequence is the ordered list of email and call steps of a campaign, each with a delay. You save templates with `save_template`, the steps with `save_sequence_steps`, and turn a lead into a draft with `draft_message`.
:::

## When you need this

Before the first email of a campaign. An integrator usually writes the templates with the client and sets the sequence once; the business owner edits wording later by saving a new version.

Templates are the owner's own texts. They are not part of a pack: [hu-webshop](../packs/hu-webshop.md) brings fields, signals, enrichers and pipelines, but you write the emails yourself.

## How it works

```mermaid
flowchart LR
  T1[Template first-touch v1] -.-> T2[Template first-touch v2 active]
  S0[Step 0 email<br/>first-touch] --> S1[Step 1 call<br/>after 3 days] --> S2[Step 2 email<br/>follow-up, after 7 days]
  T2 --> D[draft_message]
  S0 --> D
  L[Company + contact + enrollment data] --> D
  D --> M[Message status draft]
```

- **Templates have a key and versions.** Saving a template with an existing `key` adds a new version (1, 2, 3, ...). Exactly one version per key is active. Old versions are never changed, so every message remembers the exact version it came from (`template_id` on the message).
- **Steps point at a template, drafts use its active version.** A step stores the template it was set up with, but when a draft is made the system uses the currently active version of that template's key. Editing a text therefore means saving a new version; you do not have to touch the sequence.
- **A sequence belongs to one campaign.** Steps are ordered (position 0, 1, 2, ...). A step's channel is `email` (needs a template) or `call` (becomes a call task, no template).
- **Delays count from the last sent message.** `delay_days` of a step is the wait after the previous message was sent. The first step's delay is not used: the first email is drafted when you call `draft_message`, never by itself.
- **An empty placeholder blocks the draft.** If any placeholder of the subject or body has no value for this lead, no draft is made and you get `empty_placeholder` with the missing names. The system never sends a gap like "Dear ,".

## Before your first draft

Check these, or `draft_message` will refuse:

- [ ] Every field the template uses has a value for the lead (see [Which fields fill themselves](#which-fields-fill-themselves-hu-webshop-pack)); fill the rest with `set_fields`.
- [ ] The campaign's sender identity has a `display_name` if the template uses `{{sender_name}}` (without one, `{{sender_name}}` is empty and the draft fails with `empty_placeholder`).
- [ ] The lead has a recipient with an email: an enrolled contact or the company's primary contact (`no_recipient` otherwise).
- [ ] The recipient is not on the do-not-contact list (`recipient_suppressed`).
- [ ] The template key has an active version (`no_active_template`), and the campaign has an email step (`no_email_step`).

## Configure it

### A template

```json
{
  "key": "first-touch",
  "subject": "Kérdés a {{brand_name}} webshopról",
  "body": "Kedves {{greeting_name}}!\n\nMegnéztem a {{brand_name}} webshopját ({{webshop_engine}}), és lenne egy ötletem a rendelések feldolgozására.\n\nRáér a jövő héten 15 percre?\n\n{{sender_name}}",
  "activate": true
}
```

| Key | Meaning | Default |
|---|---|---|
| `key` | The template's name. Lowercase letters, digits, `_` and `-`, starts with a letter or digit, at most 63 characters. Saving the same key again adds a version. | required |
| `subject` | Email subject; may hold placeholders. | required |
| `body` | Plain-text email body; may hold placeholders. Line breaks are kept. The sender's signature is added at send time, not here. | required |
| `activate` | `true` makes this new version the active one. `false` stores it for later (activate it with `activate_template`). | `true` |

### Placeholder syntax

A placeholder is `{{name}}`, optionally with spaces inside the braces (`{{ name }}`). The name must be lowercase: a letter first, then letters, digits or `_`. Anything else between `{{` and `}}`, such as `{{Brand-Name}}`, is refused when saving (`invalid_placeholder`).

### What a placeholder can read

The data of one lead, merged in this order (a later source wins when two use the same name):

| Source | Names you can use |
|---|---|
| Company, built-in | `name`, `legal_name`, `country`, `tax_no`, `reg_no`, `phone`, `address`, `source` |
| Company, computed | `crawl_status` (`done`, `empty` or `failed`, the latest crawl attempt) |
| Company, custom fields | every company field key you defined, e.g. `brand_name`, `greeting_name`, `ceo_name`, `webshop_engine`, `product_url` in the hu-webshop pack |
| Contact (the recipient) | `full_name`, `email`, `phone_e164`, `role`, and every contact custom field |
| Enrollment | the enrollment's own field values (campaign fields) |
| Sender | `sender_name` (the sender identity's display name), `sender_email` |

The recipient is the enrollment's contact, or the company's primary contact when the lead was enrolled as a company. Field values are the current winning values (see [Fields and facts](../data-model/fields-facts.md)). Numbers and booleans are written as text (`12500000`, `true`).

### Which fields fill themselves (hu-webshop pack)

A placeholder only works when the lead has a value. In the hu-webshop pack some fields are filled automatically, others only by you:

| Filled by | Fields |
|---|---|
| The crawl (scrape profile `facts`) | `tax_no`, `reg_no`, `legal_name`, and `webshop_engine` only when an engine was detected |
| The registry lookup (when a tax or registration number exists) | `legal_name`, `ceo_name`, `revenue`, `profit`, `employees`, `financial_year` |
| The AI qualifier | `is_serious`, `has_webshop`, `profile` |
| Nobody: you fill them with `set_fields` | `brand_name`, `greeting_name`, `product_url` (defined by the pack, never filled by it) |

So the example template below fails with `empty_placeholder` for every lead until you have set `brand_name` and `greeting_name` by hand, and for every shop where no engine was detected. Either fill those fields during lead review, or write templates that use only fields you know are filled.

:::warning
There is no `{{domain}}` or `{{website}}` placeholder: the website is a company presence, not a field. If you want the shop's address in the text, define a company field for it (the pack's `product_url` is an example) and fill it.
:::

### A sequence

`save_sequence_steps` takes the full list of steps of a campaign; their order in the array is their position.

```json
[
  { "channel": "email", "template_id": "7d9f1b3c-5e7a-4c2e-8f1a-3b5d7f9a1c3e" },
  { "channel": "call", "delay_days": 3 },
  { "id": "4e6a8c1e-3f5b-4d7a-9e1c-5b7d9f1a3c5e", "channel": "email", "delay_days": 7, "template_id": "1c3e5a7c-9e2b-4d6f-8a1c-5e7a9c1e3b5d" }
]
```

| Key | Meaning | Default |
|---|---|---|
| `id` | An existing step to keep and update. Leave it out for a new step. Steps of the campaign that are not in the list are deleted. | new step |
| `channel` | `email` (the step becomes a draft) or `call` (the step becomes a call task). | required |
| `template_id` | Any version of the template to use; required for `email`. Drafts always use the active version of that template's key. | none |
| `delay_days` | Whole days to wait after the previous message was sent. `0` means due at once. Ignored on the first step. | `0` |

:::note
There is no separate "task" channel: a `call` step is the task step, and it creates a task of kind `call`. Other task kinds (`meeting`, `todo`) are not sequence steps; create them with `create_task`. Start a sequence with an email step: the first step is only ever drafted by `draft_message`, which drafts email steps.
:::

## Do it with the API

### Save and activate templates

```http
POST /rest/v1/rpc/save_template
Content-Profile: api_v1
Content-Type: application/json

{
  "p_values": {
    "key": "follow-up",
    "subject": "Még egy gondolat a {{brand_name}} webshopról",
    "body": "Kedves {{greeting_name}}!\n\nCsak rákérdeznék az előző levelemre. Van értelme beszélnünk?\n\n{{sender_name}}"
  }
}
```

Returns the new version's id (a UUID). Errors:

| Error | Meaning |
|---|---|
| `invalid_template_key` | The key is missing or not in the allowed format. |
| `template_text_required` | Subject or body is empty. |
| `invalid_placeholder` | Something between `{{ }}` is not a valid placeholder name; the detail lists them. |
| `values_must_be_object` | `p_values` is not a JSON object. |

Switch back to an older version (or activate one saved with `"activate": false`):

```http
POST /rest/v1/rpc/activate_template
Content-Profile: api_v1
Content-Type: application/json

{ "p_id": "7d9f1b3c-5e7a-4c2e-8f1a-3b5d7f9a1c3e" }
```

Error: `template_not_found`.

List templates. The `placeholders` column lists the names used in subject and body, so a UI can preview which data a lead needs:

```http
GET /rest/v1/templates?order=key,version.desc
Accept-Profile: api_v1
```

```json
[
  {
    "id": "7d9f1b3c-5e7a-4c2e-8f1a-3b5d7f9a1c3e",
    "key": "first-touch",
    "version": 2,
    "active": true,
    "channel": "email",
    "subject": "Kérdés a {{brand_name}} webshopról",
    "body": "Kedves {{greeting_name}}! ...",
    "placeholders": ["brand_name", "greeting_name", "sender_name", "webshop_engine"],
    "created_at": "2026-12-04T08:30:00Z",
    "updated_at": "2026-12-04T08:30:00Z"
  }
]
```

### Save the sequence

```http
POST /rest/v1/rpc/save_sequence_steps
Content-Profile: api_v1
Content-Type: application/json

{
  "p_campaign_id": "a3c1e5f7-2b4d-4e6f-8a1c-3e5d7f9b1c2a",
  "p_steps": [
    { "channel": "email", "template_id": "7d9f1b3c-5e7a-4c2e-8f1a-3b5d7f9a1c3e" },
    { "channel": "email", "delay_days": 5, "template_id": "1c3e5a7c-9e2b-4d6f-8a1c-5e7a9c1e3b5d" }
  ]
}
```

Errors: `campaign_not_found`, `values_must_be_array`, `invalid_step_channel` (not `email` or `call`), `template_required` (an email step without `template_id`), `invalid_delay` (negative), `template_not_found`, `step_not_found` (an `id` that is not a step of this campaign).

Read it back:

```http
GET /rest/v1/sequence_steps?campaign_id=eq.a3c1e5f7-2b4d-4e6f-8a1c-3e5d7f9b1c2a&order=position
Accept-Profile: api_v1
```

Columns: `id`, `campaign_id`, `position`, `channel`, `delay_days`, `template_id`, `created_at`, `updated_at`.

### Draft a message

```http
POST /rest/v1/rpc/draft_message
Content-Profile: api_v1
Content-Type: application/json

{ "p_enrollment_id": "0d9b7f1e-3c2a-4b8e-a1f4-6e2d9c8b7a65" }
```

Without `p_step_id` it drafts the lead's next email step (the first one for a new lead). Pass `p_step_id` to draft a specific email step of the campaign. It returns the message id; the draft appears in the `inbox` view with status `draft` and a `message.drafted` event is recorded.

`draft_message` does not look at delays, stages, replies or the campaign status. Without `p_step_id`, after the first email was sent, it drafts the next email step at once: it skips call steps and the step's `delay_days`, and it does so even for leads that replied or are in a won or lost stage. Use it for the first email and for deliberate manual steps; leave follow-ups to the schedule.

Calling it twice for the same step returns the same message: there is at most one live (draft, approved, scheduled or sent) message per lead and step. To draft many leads, call it once per enrollment; each call stands alone, so one refused lead does not stop the others.

| Error | Meaning and fix |
|---|---|
| `empty_placeholder` | A placeholder has no value for this lead. The error detail lists the names, comma-separated (e.g. `greeting_name,webshop_engine`). Fill the fields (`set_fields`) or change the template, then draft again. |
| `no_recipient` | The lead has no contact with an email (no enrolled contact and no primary contact). Pick a contact first. |
| `recipient_suppressed` | The recipient's email, its domain or the company's website domain is on the do-not-contact list. |
| `no_email_step` | No email step left after the lead's current step, or `p_step_id` is a call step or not in this campaign. |
| `no_active_template` | The step's template key has no active version. |
| `enrollment_not_found` | Unknown enrollment id. |

The error body follows PostgREST's format, for example:

```json
{ "code": "22023", "message": "empty_placeholder", "details": "greeting_name,webshop_engine", "hint": null }
```

See [Errors](../api/errors.md) for the general rules.

## Good to know

:::tip
Preview a template on a **test lead** (a test company with a contact at an address of your own) before a batch: call `draft_message`, read the result in `inbox`, adjust the template (new version), and only then draft real leads. Do not preview on a real lead: a draft cannot be discarded, and drafting the same step again returns the existing draft with the old text, so that lead keeps it.
:::

:::warning
A "draft everyone" script that you run twice drafts follow-ups early: on the second run, every lead whose first email was already sent gets its next email step drafted at once, ignoring the delay. Run such a script only for leads that have no message yet (check `enrollment_detail` or `inbox` first).
:::

:::warning
There is no API call to edit a draft's text or to delete a draft. To change wording, fix the template or the lead's fields before drafting. For a one-off change, create a Gmail draft (`create_gmail_draft`), edit it in Gmail and send it there; the sync still recognises it as sent (see [Replies and follow-ups](replies-follow-ups.md)).
:::

:::warning
`save_sequence_steps` replaces the whole list. Send the `id` of every step you want to keep; a step left out is deleted. When a lead's current step is deleted, the lead falls back to the first step. In a `draft_only` campaign its follow-ups then stall (drafting the first step again just returns its already sent message); in a `scheduled` campaign the next due follow-up becomes a `todo` task with `message_status_conflict`. Avoid removing or reordering steps while leads are in the middle of the sequence; add new steps at the end instead.
:::

## Related

- [Mailboxes and sending](mailboxes-sending.md): what happens after a draft is approved.
- [Replies and follow-ups](replies-follow-ups.md): how later steps become drafts or call tasks.
- [Fields and facts](../data-model/fields-facts.md): defining the fields your placeholders read.
- [Campaigns](../campaigns/campaigns.md): the campaign a sequence belongs to.
- [Do-not-contact](../data-model/do-not-contact.md): why a draft is refused with `recipient_suppressed`.
