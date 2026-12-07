# Frontend

The frontend pavement: ready-made parts every screen is built from. The spec is `../../pm/PAVEMENT.md`.

## Layers

| Package | What it does | Use it for |
|---|---|---|
| `@crm/core` | Talks to the backend: sign-in, workspace header, typed view reads, RPC calls, errors, realtime, jobs. No Vue | Scripts, tests, anything outside Vue |
| `@crm/vue` | `createCrm` plugin, session store, `useView`, `usePagedView`, `useRow`, `useAction`, `useRpcRunner`, `useJob`, `useFieldDefinitions`, plus the area composables below | Screens and custom components |
| `@crm/ui` | Primitives (`Button`, `Input`, `Dialog`, `Badge`) and parts (`ActionButton`, `FieldValue`, `FieldInput`, `FactSource`, `StatusChip`, `StateView`, dialogs) | Building screens |

## Domain parts by area

Each area has its parts in `packages/ui/src/<area>` and its composables in `packages/vue/src/<area>`; the playground has one page per area.

| Area | Main parts | Composables | Playground |
|---|---|---|---|
| Leads | `LeadTable` (triage and "in progress" by props: stage filter, columns, presets, bulk actions), `StageTabs`, `StageBadge`, `StagePicker`, `OutcomeActions`, `BulkActionBar`, `PresetPicker`, `ColumnChooser` | `useCampaignBoard`, `useCampaignStages`, `useLeadPresets`, `useBulkAction`, `isTriageStage`, `isInProgressStage` | `/leads` |
| Review | `ScreenshotPane`, `DecisionCard`, `ContactPicker`, `EnricherRunButton`, `UnsavedChangesDialog` | `useLatestCrawl`, `contactCandidates`, `useKeyboardShortcuts`, `useReviewShortcuts`, `useLeadCursor`, `useUnsavedGuard` | `/review` |
| Outreach | `MapsSearchForm`, `MessageReview`, `MessageView`, `SendChoices`, `ScheduleForm`, `DraftMessageButton`, `DealBoard`, `CloseDealDialog` | `useMapsSearch`, `useMessageQueue`, `useSendJob`, `useDealBoard` | `/outreach` |
| Company | `CompanyTimeline`, `ContactList`, `ContactForm`, `CompanyData` | `useCompanyFields`, `useFacts`, `useTimeline` | `/review` |
| Settings | `CampaignForm`, `OutcomeReasonsEditor`, `StagesEditor`, `RulesEditor` + `ConditionBuilder`, `SequenceEditor`, `TemplateEditor` + `TemplatePreview`, `SenderIdentityPicker`, `SuppressionList`, `JsonEditor` and the config editors (scrape profiles, enrichers, signals with backfill, webhooks, workspace settings) | `settingsViews`, `useCampaignViewKey`, `useDraft`, placeholders | `/settings` |

Campaign UI configuration lives in `campaigns.view`: `presets` (saved lead-table columns and sort) and `outcome_reasons` (reason prompt per stage key; `LeadTable` uses them unless a `stageReasons` prop is passed). Write it only with a fresh read and `{ ...view, <key> }`, never from scratch.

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

Demo data for the playground: `SEED_EMAIL=<login> SEED_PASSWORD=<password> node playground/scripts/seed.mjs` (after `npm run dev` once; the workspace needs the hu-webshop pack) creates a campaign with leads in several stages, a sender, a template, drafts, a note and a deal.

Integration tests create their own logins and workspaces and delete them afterwards. To sign in to the playground, create a login with `scripts/create-workspace.sh <email> "<name>" hu-webshop` in `v2/`.
