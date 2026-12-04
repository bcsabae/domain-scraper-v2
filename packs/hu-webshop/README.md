# hu-webshop pack

Configuration for qualifying Hungarian webshop and building-material leads: company fields, today's 17 crawl signals, the default scrape profile (from the old `config.yaml`), the beszamolo registry enricher, the AI lead qualifier (from the n8n "scrape lead qualifier" flow) and the outreach and sales pipelines.

It installs through the public `api_v1` RPCs, as the workspace owner, into a workspace that has none of these yet (as its owner); re-applying it updates the same rows by name:

```bash
packs/install.sh hu-webshop <workspace_id> <owner_user_id>
```

Email templates are not part of the pack: they are the owner's own texts and are entered in the app.

## Triage

The outreach pipeline has three automatic stages, Strong, Needs check and Dead, which qualification rules keep re-sorting as crawl, registry and AI results arrive. Rules belong to a campaign, so the pack does not install them; a campaign's rules for this pack typically are:

```json
[
  {"condition": {"field": "crawl_status", "op": "in", "value": ["failed", "empty"]}, "stage_key": "dead", "outcome_reason": "no pages / blocked"},
  {"condition": {"all": [
    {"field": "crawl_status", "op": "eq", "value": "done"},
    {"field": "tax_no", "op": "exists"},
    {"field": "reg_no", "op": "exists"},
    {"any": [{"field": "webshop_engine", "op": "exists"}, {"field": "has_webshop_cart", "op": "eq", "value": true}]}
  ]}, "stage_key": "strong"},
  {"condition": {"field": "crawl_status", "op": "eq", "value": "done"}, "stage_key": "needs_check", "outcome_reason": "missing data"}
]
```

A lead you move to Qualified, Disqualified or Alternative services is never moved by a rule again.
