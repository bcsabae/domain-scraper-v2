# Outreach CRM

Supabase backend, worker and frontend of the Outreach CRM. Specs and build process live in `../pm` (start at `../pm/START_HERE.md`).

## Local backend

Requires Docker and Node.

```bash
npm install --ignore-scripts
npx supabase start
npm run db:reset
npm run db:test
```

- `npm run db:reset` rebuilds the local database from `supabase/migrations`.
- `npm run db:test` runs the pgTAP tests in `supabase/tests` (`*.test.sql`; `_helpers.psql` is shared setup included by each test).
- `npm run types` regenerates `types/api_v1.ts` from the local `api_v1` schema; `npm run types:check` compiles it.

Clients use only the `api_v1` schema; it is the only schema the local API exposes.

Other checks:
- `npm run test:packs` installs every pack into a throwaway workspace and runs its checks.
- `npm run check:functions` type-checks and lints the edge functions.
- `npm run test:functions` serves the edge functions with a mocked Google token endpoint and runs the Deno tests (run `npx supabase start` afterwards).

## Try it

```bash
scripts/create-workspace.sh you@example.com "My agency" hu-webshop
```

It asks for a password (12+ characters), creates the login (self sign-up is off), a workspace you own, and installs the `hu-webshop` pack. Sign in with that email and password through Supabase Auth, then call `api_v1` with the header `Accept-Profile: api_v1` (reads) or `Content-Profile: api_v1` (RPCs), e.g. `POST /rest/v1/rpc/upsert_company`. Studio (http://127.0.0.1:54323) shows the data.

## Worker

`worker/` is the job worker (Python, Playwright). Run it in Docker against the local stack:

```bash
scripts/create-worker.sh <workspace_id> worker@example.test
cp worker/.env.example worker/.env
docker compose up -d --build worker
```

Fill `worker/.env` first (git-ignored). Settings, health check and stop timing: `worker/README.md` (Docker).

## Where things live

| Topic | Migration |
|---|---|
| Schemas, error helpers, predicates, allowed-value lists, tenant table setup | `…100000_foundation`, `…100100_tenancy` |
| Tables | `…100200_crm_core`, `…100300_enrichment`, `…100400_outreach`, `…100500_facts_activities`; cross-table rules in `…100600_integrity` |
| Facts → attributes projection, `set_fields`, field definitions, `fields.changed` | `…100700_fields` |
| Shared RPC helpers: activities, job enqueue, conditions, templating, suppression | `…100800_rpc_support` |
| Companies, contacts, presences, merges, archive, notes, tasks, owners, suppressions | `…100900_crm_rpcs` |
| Campaigns, enrollment, qualification, stages, drafting, delivery, sent, deals | `…101000_outreach_rpcs` |
| Crawl, enrichers, backfill, Maps, manual webhooks | `…101100_scraping_rpcs` |
| Configuration writes (pipelines, profiles, signals, templates, mailboxes, webhooks, rules, steps, segments) | `…101200_config_rpcs` |
| Read views | `…101300_views` |
| Webhook fan-out, Realtime broadcast, `task.due` | `…101400_events` |
| Worker API (claim/renew/complete/fail, job contexts), crawl/registry saving, Gmail sync and replies, follow-up engine, recrawls | `…101500_queue` |
| Website form, Gmail OAuth, Vault secrets | `…101600_edge_doors` |
| Workspaces view and settings, erasure, retention, Vault cleanup | `…101700_workspace_admin` |
| All pg_cron schedules and the api_v1 grants | `…101800_schedules_and_grants` |

Contracts: `../pm/supabase_schema/API_SURFACE.md`, `EVENTS.md`, `JOBS.md`.

## Migrations

`supabase/migrations/<YYYYMMDDHHMMSS>_<area>.sql`, applied in order. Core never contains niche (country or industry) specifics; those live in `packs/`.
