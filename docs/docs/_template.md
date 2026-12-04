---
title: "Page title (what the reader wants to do or understand)"
sidebar_position: 2
description: "One sentence shown in link previews and the section index."
---

# Page title

:::tip TL;DR
At most 1–2 sentences: what this is and what the reader does with it.
:::

## When you need this

Who touches this and at which point of their work (a business owner running campaigns, or an integrator setting it up for a client).

## How it works

Plain explanation. A Mermaid diagram if a flow helps:

```mermaid
flowchart LR
  A[Company added] --> B[Crawl] --> C[Rules sort the lead]
```

## Configure it

A realistic, complete JSON example of the configuration, then every key explained.

```json
{
  "example_key": "value"
}
```

| Key | Meaning | Default |
|---|---|---|
| `example_key` | What it changes | `value` |

## Do it with the API

```http
POST /rest/v1/rpc/example_rpc
Content-Type: application/json

{ "p_example": "value" }
```

What comes back, and the errors you can get.

## Good to know

:::tip
A practical hint.
:::

:::warning
A pitfall that costs time or money.
:::

## Related

- [Another page](../campaigns/overview.md)
