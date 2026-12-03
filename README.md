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
- `npm run test:functions` serves the edge functions with a mocked Google token endpoint and runs the Deno tests (run `npx supabase start` afterwards).

## Try it

```bash
scripts/create-workspace.sh you@example.com a-password "My agency" hu-webshop
```

This creates a login, a workspace you own and installs the `hu-webshop` pack. Sign in with that email and password through Supabase Auth, then call `api_v1` with the header `Accept-Profile: api_v1` (reads) or `Content-Profile: api_v1` (RPCs), e.g. `POST /rest/v1/rpc/upsert_company`. Studio (http://127.0.0.1:54323) shows the data.

## Migrations

`supabase/migrations/<YYYYMMDDHHMMSS>_<area>.sql`, applied in order. Core never contains niche (country or industry) specifics; those live in `packs/`.
