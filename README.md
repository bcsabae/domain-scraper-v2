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

## Migrations

`supabase/migrations/<YYYYMMDDHHMMSS>_<area>.sql`, applied in order. Core never contains niche (country or industry) specifics; those live in `packs/`.
