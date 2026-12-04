---
title: "Mailboxes and sending"
sidebar_position: 3
description: "Connect a Gmail mailbox, set up sender identities with signatures, and send each approved message as a Gmail draft, right now or at a scheduled time."
---

# Mailboxes and sending

:::tip TL;DR
A mail account is a connected Gmail mailbox; a sender identity is the From address, name and signature a campaign sends with. Per message you choose Gmail draft, send now or schedule (or let `approve_message` follow the campaign's `default_send_mode`), and the worker does the Gmail call safely, never sending twice.
:::

## When you need this

- **Once per mailbox (owner, manual):** set up a Google OAuth app, connect the mailbox, add a sender identity. A campaign cannot even be created without a sender identity.
- **Every day (business owner):** decide how each reviewed draft leaves: approve, Gmail draft, send now, schedule, or record a mail you sent yourself.

## How it works

```mermaid
flowchart LR
  MA[Mail account<br/>Gmail login] --> SI[Sender identity<br/>From, name, signature]
  SI --> C[Campaign<br/>sender_identity_id<br/>default_send_mode]
  C --> D[Draft]
  D -->|create_gmail_draft| J1[send job: create_draft]
  D -->|send_now / schedule_message| J2[send job: send at time]
  J1 --> G1[Draft in your Gmail]
  G1 -->|you press Send| S[Sent]
  J2 --> S
```

- **Mail account** (`save_mail_account`): one Gmail login, for example `anna@agency.example`. Its OAuth token is stored encrypted in Supabase Vault, never in a table. A mail account without a token is "not connected".
- **Sender identity** (`save_sender_identity`): the address mail goes out from, with a display name and an optional HTML signature. It belongs to one mail account. Templates can use `{{sender_name}}` and `{{sender_email}}`.
- **Campaign**: names one sender identity and a `default_send_mode`: `draft_only` (default) or `scheduled`.
- **Message**: every approved message gets a `delivery`: `gmail_draft` (you send it from Gmail) or `app_send` (the worker sends it). Sending is a background job of kind `send` that the worker picks up; the message status shows the progress (see [Outreach](overview.md)).

## Configure it

### Connect Gmail (manual owner step)

Connecting a mailbox is done by hand once per mailbox. You need a Google OAuth app; the platform gives you the rest. Two people may have to take part: `start_mailbox_connect` needs the **workspace owner's** login, and the Google consent needs the **mailbox's own Google login**. If you are an integrator, the client signs in to Google for step 4.

Run the commands below from the `v2/` folder.

**1. Create the Google OAuth app** (Google Cloud Console, once for all mailboxes):

1. Create a project and enable the **Gmail API**.
2. Configure the OAuth consent screen:
   - **Internal** works only for mailboxes of the Google Workspace organisation that owns the project. For an integrator that means: create the app in the client's Workspace, not your own.
   - **External** in "Testing" mode: add every mailbox as a test user, otherwise Google refuses the consent (the callback then answers `missing_code_or_state`). Google also expires refresh tokens of Testing apps after 7 days.
   - `gmail.modify` is a restricted scope: a published External app that Google has not verified shows an "unverified app" warning, and a public release needs Google's verification.
3. Add the scope `https://www.googleapis.com/auth/gmail.modify` (read replies, create drafts, send).
4. Create an **OAuth client ID** of type **Web application** and add this authorized redirect URI (local Supabase):
   `http://localhost:54321/functions/v1/gmail-oauth-callback`
5. Note the client ID and client secret.

**2. Give the client to the platform.** The callback edge function and the worker both need it.

For the edge function, put the values in an env file and serve the functions with it. It only needs to run while you connect mailboxes; stop it (Ctrl+C) afterwards.

```bash
cat > supabase/functions/.env.local <<'EOF'
GOOGLE_CLIENT_ID=1234567890-abc.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-your-client-secret
GMAIL_OAUTH_REDIRECT_URI=http://localhost:54321/functions/v1/gmail-oauth-callback
EOF
npx supabase functions serve --env-file supabase/functions/.env.local
```

| Variable | Meaning |
|---|---|
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | The OAuth client from step 1. Required: without them the function fails with an error. |
| `GMAIL_OAUTH_REDIRECT_URI` | Exactly the redirect URI registered at Google. Required. |
| `GMAIL_OAUTH_DONE_URL` | Optional, for a future UI: where the browser is sent after the callback, with `?status=...`. Leave it out; the callback then answers with JSON such as `{"status": "connected"}`, which you read in the browser. |

For the worker, set the same client in `worker/.env` and let it claim the Gmail job kinds (the example file ships with `crawl` only). See [Jobs and worker](../events-automation/jobs-worker.md) for running the worker.

```bash
WORKER_KINDS=crawl,send,sync
GOOGLE_CLIENT_ID=1234567890-abc.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-your-client-secret
```

The worker refuses to start when `send` or `sync` is in `WORKER_KINDS` but the Google client is missing.

**3. Register the mailbox and its sender identity** (API calls below): `save_mail_account`, then `save_sender_identity`. Create the identity before connecting: no view lists mail accounts, so the `connected` flag is only visible through the `sender_identities` view.

**4. Connect.** As the workspace owner, call `start_mailbox_connect`. It returns a one-time `state` (valid 15 minutes). Open Google's consent page in a browser with that state:

```http
GET https://accounts.google.com/o/oauth2/v2/auth?client_id=1234567890-abc.apps.googleusercontent.com&redirect_uri=http%3A%2F%2Flocalhost%3A54321%2Ffunctions%2Fv1%2Fgmail-oauth-callback&response_type=code&scope=https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fgmail.modify&access_type=offline&prompt=consent&login_hint=anna%40agency.example&state=<state from start_mailbox_connect>
```

`access_type=offline` and `prompt=consent` are required: they make Google return a refresh token. Sign in with the mailbox's own Google account and accept. Google redirects to `gmail-oauth-callback`, which checks the state, exchanges the code for tokens, and stores them in Vault. The mailbox is connected when `sender_identities.connected` is `true`.

| Callback status | HTTP | Meaning |
|---|---|---|
| `connected` | 200 | Done. |
| `missing_code_or_state` | 400 | Google did not send a code (you clicked Cancel, or the mailbox is not a test user of a Testing app). |
| `invalid_oauth_state` | 403 | The state is unknown, already used or older than 15 minutes. Call `start_mailbox_connect` again. |
| `token_exchange_failed` | 502 | Google refused the code (wrong client secret or redirect URI). |
| `refresh_token_required` | 400 | Google returned no refresh token. The state is used up: call `start_mailbox_connect` again and open the URL with `access_type=offline&prompt=consent`. |
| `mail_account_not_found` | 404 | The mail account no longer exists. |
| `internal_error` | 500 | Any other failure; check the function's log. |

**5. Do one test send.** Create a test lead with a contact at an outside address you own, draft a message, call `send_now`, and check that the mail arrives once, that the message becomes `sent` in `inbox`, and that it was not sent twice. A reply from that address should then show up as a `received` message within a few minutes.

### Sender identity

```json
{
  "mail_account_id": "3b5d7f9a-1c3e-4a5c-8e7a-9c1e3b5d7f9a",
  "email": "anna@agency.example",
  "display_name": "Anna from Agency",
  "signature_html": "<p>Anna<br>Agency Kft. | +36 30 123 4567<br><a href=\"https://agency.example\">agency.example</a></p>"
}
```

| Key | Meaning | Default |
|---|---|---|
| `id` | Pass it to update an existing identity; leave it out to create one. | new identity |
| `mail_account_id` | The connected mailbox that sends for this identity. Required when creating. | none |
| `email` | The From address. Unique in the workspace. | required |
| `display_name` | The name in the From header (`Anna from Agency <anna@agency.example>`) and the value of `{{sender_name}}`. Without it, templates using `{{sender_name}}` fail with `empty_placeholder`. | none |
| `signature_html` | HTML signature. It is added under the body (separated by `--`) in the HTML version of every mail the worker builds. The plain-text version has no signature. | none |

When updating, keys you leave out keep their value; `"display_name": null` clears it.

### Campaign send settings

The campaign holds only the default; each message can still go another way. The keys below sit on the campaign (see [Campaigns](../campaigns/campaigns.md)):

```json
{
  "sender_identity_id": "9f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a",
  "default_send_mode": "draft_only",
  "settings": {
    "send_delay_minutes": 30,
    "stage_on_sent": "contacted",
    "stage_on_reply": "replied"
  }
}
```

| Key | Meaning | Default |
|---|---|---|
| `sender_identity_id` | Who the campaign's mail comes from. | required |
| `default_send_mode` | What `approve_message` does. `draft_only`: approval creates a Gmail draft and you send it from Gmail. `scheduled`: approval schedules the send, `send_delay_minutes` from now, and due follow-ups are approved and scheduled by themselves. Any other value: `invalid_send_mode`. | `draft_only` |
| `settings.send_delay_minutes` | The wait before a `scheduled` approval actually goes out (a window to change your mind with `unschedule_message`). Whole minutes, 0 or more. | `0` |
| `settings.stage_on_sent` | Stage the lead moves to when a message is sent (only forward, only from an open stage). | none |
| `settings.stage_on_reply` | Stage the lead moves to when a reply arrives. | none |

:::warning
`update_campaign` replaces the whole `settings` object. Sending `{"settings": {"send_delay_minutes": 30}}` alone wipes `stage_on_sent` and `stage_on_reply`; always send all settings keys together. Keys other than the four above are refused (`invalid_campaign_settings`), and a stage key that is not a stage of the campaign's pipeline gives `unknown_campaign_stage`.
:::

## Do it with the API

### Mailbox and identity

```http
POST /rest/v1/rpc/save_mail_account
Content-Profile: api_v1
Content-Type: application/json

{ "p_provider": "gmail", "p_login_email": "anna@agency.example" }
```

Returns the mail account id. Calling it again with the same login returns the same id. `gmail` is the only provider; any other value is refused by a database check (a raw `23514` check-constraint error, not a named code).

```http
POST /rest/v1/rpc/start_mailbox_connect
Content-Profile: api_v1
Content-Type: application/json

{ "p_mail_account_id": "3b5d7f9a-1c3e-4a5c-8e7a-9c1e3b5d7f9a" }
```

Returns the `state` text. Errors: `forbidden` (only the workspace owner may connect a mailbox), `mail_account_not_found`.

```http
POST /rest/v1/rpc/save_sender_identity
Content-Profile: api_v1
Content-Type: application/json

{
  "p_values": {
    "mail_account_id": "3b5d7f9a-1c3e-4a5c-8e7a-9c1e3b5d7f9a",
    "email": "anna@agency.example",
    "display_name": "Anna from Agency",
    "signature_html": "<p>Anna<br>Agency Kft.</p>"
  }
}
```

Returns the identity id. Errors: `mail_account_not_found`, `sender_identity_not_found` (unknown `id`), `values_must_be_object`. Two cases come back as raw database errors rather than named codes: an `email` already used by another identity of the workspace (`23505`, unique violation), and creating an identity without `mail_account_id` or `email` (`23502`, not-null violation).

Check the connection:

```http
GET /rest/v1/sender_identities?select=id,email,display_name,login_email,connected
Accept-Profile: api_v1
```

```json
[
  {
    "id": "9f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a",
    "email": "anna@agency.example",
    "display_name": "Anna from Agency",
    "login_email": "anna@agency.example",
    "connected": true
  }
]
```

### Sending a message

All of these take the message id and return nothing on success.

| Call | Allowed from | Result |
|---|---|---|
| `approve_message` | `draft` | Follows the campaign: `draft_only` → like `create_gmail_draft`; `scheduled` → scheduled for now + `send_delay_minutes`. |
| `create_gmail_draft` | `draft`, `approved`, `scheduled` | Status `approved`, delivery `gmail_draft`; the worker puts the mail in your Gmail Drafts. A queued send is cancelled. |
| `send_now` | `draft`, `approved`, `scheduled` | Status `scheduled` for now, delivery `app_send`; the worker sends it within moments. |
| `schedule_message` | `draft`, `approved`, `scheduled` | Status `scheduled` at `p_send_at`, delivery `app_send`. |
| `unschedule_message` | `scheduled` | Back to `approved`, delivery cleared, queued send cancelled. |
| `mark_sent` | `draft`, `approved`, `scheduled` | Records a mail you sent another way (status `sent`, `sent_at` = `p_sent_at`, default now). Any queued send is cancelled. |

```http
POST /rest/v1/rpc/approve_message
Content-Profile: api_v1
Content-Type: application/json

{ "p_message_id": "5b0e2f1c-8a43-4c1e-9d7a-2f6c1b9e7d10" }
```

```http
POST /rest/v1/rpc/schedule_message
Content-Profile: api_v1
Content-Type: application/json

{ "p_message_id": "5b0e2f1c-8a43-4c1e-9d7a-2f6c1b9e7d10", "p_send_at": "2026-12-07T08:30:00+01:00" }
```

```http
POST /rest/v1/rpc/mark_sent
Content-Profile: api_v1
Content-Type: application/json

{ "p_message_id": "5b0e2f1c-8a43-4c1e-9d7a-2f6c1b9e7d10", "p_sent_at": "2026-12-04T10:05:00+01:00" }
```

Every way a message becomes `sent` (worker send, Gmail draft sent from Gmail, `mark_sent`) does the same: records `sent_at` as the contacted date, emits `message.sent`, moves the lead to `stage_on_sent`, and times the next sequence step.

| Error | Meaning |
|---|---|
| `message_not_found` | Unknown message id. |
| `message_status_conflict` | The message is not in a status this call accepts (the detail is the current status), e.g. approving twice, or sending a `sent` or `cancelled` message. |
| `send_at_in_past` | `schedule_message` without a time or with a past time. |
| `send_in_progress` | The worker is sending this message right now; wait a moment and look again. |
| `no_recipient`, `recipient_suppressed` | Checked again on every send request: the recipient was removed or put on do-not-contact since drafting. |
| `sender_identity_required` | The message has no sender identity (only possible for a message created outside a campaign, or after an identity was removed directly in the database; no API call deletes identities). |

### What the worker does with a send job

In plain words:

1. It reads the mailbox token from Vault, refreshes it, and checks that the token really belongs to the mail account's login. Otherwise it fails with `mailbox_account_mismatch`.
2. It builds the mail: From = display name and identity email, To = the recipient, the subject and plain-text body, plus an HTML version with the signature when there is one.
3. It stamps the mail with **our own Message-ID**, made from the message id and the sender's domain (`<5b0e2f1c-...@agency.example>`).
4. **Before** creating a draft or sending, it searches the mailbox for that Message-ID. If the mail is already there, the earlier attempt worked, and it only reports the result. Because Gmail may rewrite the header, a send also looks in Sent for a mail from the last day in the same thread to the same recipient with the same subject.
5. For a Gmail draft it creates the draft (or reuses the one it finds). For a send, it sends the existing Gmail draft if the message has one, otherwise it sends the mail directly.
6. Once Gmail accepted the mail, the job never fails, even if some details cannot be read back.

So a retry after a crash, a timeout or a worker restart never sends the email twice. Temporary Gmail errors (rate limits, 5xx) are retried with backoff; when a send job finally fails, the message turns `failed`.

| Job error (in `jobs.last_error`) | Meaning and fix |
|---|---|
| `mailbox_not_connected` | No token yet. Connect the mailbox. |
| `mailbox_reauth_required` | Google revoked the token (password change, access removed). Connect again with `start_mailbox_connect`. |
| `mailbox_account_mismatch` | The token belongs to a different Google account than `login_email`. Reconnect while signed in to the right account. |
| `draft_not_found` | The message had a Gmail draft that was deleted in Gmail and never sent. |
| `recipient_suppressed` | The recipient went on do-not-contact after the message was scheduled; the send was stopped. |

### Do-not-contact at send time

Suppressions are checked three times: when the draft is made, when you ask for delivery, and when the worker picks up the send job. A send to an address or domain that went on the do-not-contact list in the meantime is never handed to the worker: the job and the message both turn `failed` with `recipient_suppressed`. See [Do-not-contact](../data-model/do-not-contact.md).

## Good to know

:::tip
Gmail drafts are the safest start: `draft_only` lets you read every mail once more in Gmail, edit it there if needed, and press Send. The sync notices the sent draft (even edited) and marks the message `sent` within about 5 minutes. If you call `send_now` on a message that already has a Gmail draft, the worker sends that Gmail draft as it is in Gmail, including your edits there.
:::

:::note
Edits made in Gmail stay in Gmail: the stored `subject` and `body` keep the template text, so `inbox` and `enrollment_detail` show the text as drafted, not the text that was actually sent. The sent copy in Gmail is the record of what went out.
:::

:::warning
A `failed` message cannot be retried. Fix the cause (reconnect the mailbox, check the address), then call `draft_message` again for that lead: a new draft is made for the same step.
:::

:::warning
For mailboxes outside a Google Workspace (an External consent screen in "Testing" mode), Google expires refresh tokens after 7 days, and sends then fail with `mailbox_reauth_required`. Use Workspace accounts with an Internal app, or publish the app.
:::

:::note
If the sender identity's `email` differs from the mailbox login, Gmail only keeps that From address when it is set up as a "Send mail as" address of the mailbox. Simplest is one identity per mailbox with the same address.
:::

:::note
Only Gmail is supported in v1. The platform runs on local Supabase for now; the redirect URI above is the local one, and a cloud deploy guide does not exist yet.
:::

## Related

- [Templates and sequences](templates-sequences.md): how the draft is made.
- [Replies and follow-ups](replies-follow-ups.md): what the sync does after sending.
- [Campaigns](../campaigns/campaigns.md): campaign settings in full.
- [Jobs and worker](../events-automation/jobs-worker.md): running the worker, retries, `job.dead`.
- [Calling the API](../api/calling-the-api.md): auth headers.
