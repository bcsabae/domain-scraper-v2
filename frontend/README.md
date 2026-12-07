# Frontend

The frontend pavement: ready-made parts every screen is built from. The spec is `../../pm/PAVEMENT.md`.

## Layers

| Package | What it does | Use it for |
|---|---|---|
| `@crm/core` | Talks to the backend: sign-in, workspace header, typed view reads, RPC calls, errors, realtime, jobs. No Vue | Scripts, tests, anything outside Vue |
| `@crm/vue` | `createCrm` plugin, session store, `useView`, `usePagedView`, `useRow`, `useAction`, `useJob`, `useFieldDefinitions` | Screens and custom components |
| `@crm/ui` | Primitives (`Button`, `Input`, `Dialog`, `Badge`) and parts (`ActionButton`, `FieldValue`, `FieldInput`, `FactSource`, `StatusChip`, `StateView`, dialogs) | Building screens |

A screen picks the level it needs. Install once with `app.use(createCrm({ url, anonKey, storage: localStorage, workspaceMemory: browserWorkspaceMemory() }))`. Sign-in, the workspace header and realtime refresh are then handled for you.

## Rules for new code

- Read through `useView` / `useRow`, write through `useAction` (or `ActionButton`). They keep lists fresh after every action and every realtime event.
- Never create your own Supabase client and never copy backend data into a store. Keep your own UI state in a store as you like. For a one-off call, `useCrm().client.supabase` is already signed in and scoped to the workspace.
- A new backend RPC: run `npm run gen`, then add it to `RPC_CATALOG` in `packages/core/src/catalog.ts` (who may call it, which views it refreshes). Type check and tests fail until you do.
- User-facing error text lives in `packages/core/src/errors.ts`.

## Commands

Run from this folder. The local stack must be running (`npx supabase start` in `v2/`).

| Command | Does |
|---|---|
| `npm install --ignore-scripts` | Install |
| `npm run gen` | Regenerate the view and RPC lists from `../types/api_v1.ts` |
| `npm test` | Generated-file check, type check, unit, component and integration tests |
| `npm run test:unit` | Unit and component tests only (no stack needed) |
| `npm run dev` | Playground at http://localhost:5180 (writes `playground/.env.local` from the local stack) |

Integration tests create their own logins and workspaces and delete them afterwards. To sign in to the playground, create a login with `scripts/create-workspace.sh <email> "<name>" hu-webshop` in `v2/`.
