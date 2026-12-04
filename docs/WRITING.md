# Writing these docs

Everything a page writer needs. The site setup is done; only write Markdown.

## Where

- Write only in your own folder: `docs/<your-section>/`. Each section folder already has `_category_.json` (sidebar label and position) and an `overview.md`; replace the overview's body with a real section introduction.
- The sidebar is generated from the folders. Never edit `docusaurus.config.js`, `sidebars.js` or `_category_.json`.
- Order pages with `sidebar_position` (the overview is 1).
- Start from `docs/_template.md` (copy it; files starting with `_` are never published).

## Format rules

- Plain Markdown `.md` only. No `.mdx`, no JSX, no imports.
- Front matter: only `title`, `sidebar_position`, `description`. Put `title` and `description` in double quotes (a bare `:` breaks the page).
- One `#` heading per page, equal to the title.
- Code blocks always have a language: `json`, `bash`, `http`, `sql` or `mermaid`.
- Callouts: `:::note`, `:::tip`, `:::warning`, `:::danger` (end with `:::`).
- Links: relative file links with the `.md` extension, e.g. `[rules](../campaigns/rules.md)`. Never absolute URLs to this site.
- Diagrams: Mermaid code blocks.

## Every page has

- A **TL;DR** right under the `#` heading: a `:::tip TL;DR` callout of at most 1–2 sentences saying what this is and what the reader does with it.
- **JSON config examples as code blocks.** Whenever something is configured (campaign settings, scrape profiles, signals, enrichers, rules, templates, webhooks, ...), show a realistic, complete JSON example in a `json` code block, then explain its keys (a table works well). Prefer showing the JSON over describing it in prose.

## Audience and tone

- Readers are business owners and integrators, not developers of this code. Explain what things mean and which JSON configures them, not how they are implemented.
- Small technical facts are fine when useful (e.g. the worker runs in Docker); internal class or function names are not.
- Operations are API calls (`api_v1` views and RPCs). The UI is up to the reader; do not describe screens as if they exist.

## Check your work

```bash
npm run build
```

A broken link, a missing anchor or a malformed page fails the build. Preview with `npm start` (search only works in a production build: `npm run build && npm run serve`).
