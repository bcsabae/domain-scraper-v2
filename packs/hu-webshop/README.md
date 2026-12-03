# hu-webshop pack

Configuration for qualifying Hungarian webshop and building-material leads: company fields, today's 17 crawl signals, the default scrape profile (from the old `config.yaml`), the beszamolo registry enricher, the AI lead qualifier (from the n8n "scrape lead qualifier" flow) and the outreach and sales pipelines.

It installs through the public `api_v1` RPCs, as the workspace owner, into a workspace that has none of these yet (as its owner); re-applying it updates the same rows by name:

```bash
packs/install.sh hu-webshop <workspace_id> <owner_user_id>
```

Email templates are not part of the pack: they are the owner's own texts and are entered in the app.
