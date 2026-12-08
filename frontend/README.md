# Frontend

The frontend pavement: ready-made parts every screen is built from. The spec is `../../pm/PAVEMENT.md`.

## Layers

| Package | What it does | Use it for |
|---|---|---|
| `@crm/core` | Talks to the backend: sign-in, session, workspace header, typed view reads (`fetchView`, `fetchRow`), RPC calls (`callRpc`), errors and their texts, realtime, jobs, Storage signing (`signCrawlFiles`), JSON helpers (`asObject`, `asArray`, `asText`, `isWebUrl`). No Vue | Scripts, tests, anything outside Vue |
| `@crm/vue` | `createCrm` plugin, session store, reads (`useView`, `usePagedView`, `useRow`, `useCappedView`, `useJob`, `useLatestJobs`, `useCrmQuery`, `combineReads`), writes (`useAction`, `useBulkAction`), `useDraft`, `useFieldDefinitions`, `usePipelineStages`, the campaign module and the area composables below. Returns data, codes and keys, never English text | Screens and custom components |
| `@crm/ui` | Primitives (`Button`, `Input`, `Select`, `Textarea`, `Dialog`, `Badge`) and parts (`ActionButton`, `ActionError`, `FieldValue`, `FieldInput`, `FactSource`, `StatusChip`, `StateView`, `FormField`, `SaveBar`, `CellText` (the one truncation rule for table cells: cut with the full text as a tooltip), `RecordPicker`, `TruncatedNotice`, dialogs), the formatters `formatDateTime`, `formatDate`, `formatNumber`, `jobErrorText`, and the area parts. All English labels live here | Building screens |

Each package exports an explicit list of names from its `src/index.ts`; `test/publicApi.test.ts` pins the list. A new export is a deliberate change: add it to the index and update the snapshot (`npx vitest run -u packages/<package>/test/publicApi.test.ts`).

## Shared campaign module

`packages/vue/src/campaign` is used by every area:

- `useCampaign(id)`, `useCampaignStages(id)` (campaign, its pipeline stages with the start stage marked, stage counts).
- `useCampaignView(id)`: the only writer of `campaigns.view`. It reads the campaign fresh, writes `{ ...view, <key> }` and keeps every other key. `write(key, value)` or `update(key, current => next)`. Keys: `presets` (saved lead-table columns and sort, `useLeadPresets`; an entry with a `table` id belongs to that table, one without is shared by all) and `outcome_reasons` (reason prompt per stage key, `outcomeReasonsOf`).
- `useStageMove(campaignId)`: the one way to move a lead. `request(enrollmentId, stageKey)` asks the campaign's outcome reason first when the stage has one (show `StageReasonDialog`), then moves; `move(...)` moves directly; `moveMany(...)` moves a selection; `moveEach(...)` moves each lead to its own stage (used by Undo). Reason props on parts (`stageReasons`, `OutcomeSpec.reason`) only override the campaign's reasons per stage. `StagePicker`, `OutcomeActions`, `BulkActionBar` and `useReviewSession` all use it.
- Board helpers: `parseSort`, `toggleSort`, `DEFAULT_BOARD_SORT`, `BoardRow`, `BoardFilter`.

Stage keys of a pack (such as `qualified`) never appear in the packages. A screen passes them in one place, as the playground does in `playground/src/outcomes.ts`.

## Domain parts by area

Each area has its parts in `packages/ui/src/<area>` and its composables in `packages/vue/src/<area>`. Areas never import from each other; shared pieces live in `parts` (ui) or at the root and in `campaign` (vue). The playground has one page per area.

| Area | Main parts | Composables | Playground |
|---|---|---|---|
| Leads | `LeadTable` (triage, "in progress" and closed by props: stage filter, columns incl. the `stage_move` row control, presets per `tableId`, bulk actions; every move shows a notice with Undo), `StageTabs`, `StageBadge`, `StagePicker`, `StageSelect`, `StageReasonDialog`, `OutcomeActions`, `BulkActionBar`, `PresetPicker`, `ColumnChooser` | `useCampaignBoard`, `useLeadPresets`, `isTriageStage`, `isInProgressStage`, `selectStages`, `crawlState`, `enrichmentStates` | `/leads` |
| Review | `ReviewActionBar` (stage chip, outcomes, notice with Undo, contact rule), `ScreenshotPane`, `DecisionCard` (field groups, fallbacks), `ContactPicker`, `EnricherRunButton`, `UnsavedChangesDialog` | `useReviewSession` (triage queue by default or all stages, cursor, unsaved guard, reason prompt, contact-required outcomes, last decision with undo, Q/D/A/N/P keys), `useLeadCursor`, `useUnsavedGuard`, `useReviewShortcuts`, `useLatestCrawl`, `useSiteLinkRules`, `useSignedScreenshots`, `useEnricherRun`, `contactCandidates` | `/review` |
| Outreach | `MapsSearchForm`, `MessageReview`, `MessageList`, `MessageView`, `SendChoices`, `ScheduleForm`, `DraftMessageButton`, `DealBoard`, `CloseDealDialog` | `useMapsSearch`, `useMessageQueue`, `useMessageCounts`, `useSendJob`, `useDealBoard`, `dealTotals`, `approveMode`, `sendChoices`, `parseScheduleInput`, `nextWorkingMorning` | `/outreach` |
| Company | `CompanyData`, `CompanyTimeline`, `ContactList`, `ContactForm` | `useCompanyData`, `useCompanyFields`, `useFacts`, `useTimeline`, `useTimelineLabels` | `/review` |
| Settings | `CampaignForm`, `OutcomeReasonsEditor`, `StagesEditor`, `RulesEditor` + `ConditionBuilder`, `SequenceEditor`, `TemplateEditor` + `TemplatePreview`, `SenderIdentityPicker`, `SuppressionList`, `JsonEditor` and the config editors (scrape profiles, enrichers, signals with backfill, webhooks, workspace settings), `SettingsSection` (unsaved marker, saved notice), `SettingsUnsavedDialog` | `settingsViews`, `useSettingsScope` + `useSettingsReport` (editors report unsaved changes and their save to the enclosing section and page; pass the page scope to `useUnsavedGuard`), `useGuardedChoice` (a picker value that waits for the guard), `scrapeProfileBase`, the draft models (`*ToDraft`, validation codes), the editor composables (`useRecordEditor`, `useEnricherEditor`, `useScrapeProfileEditor`, `useSignalEditor`, `useWebhookEditor`, `useWorkspaceSettingsEditor`, `useOutcomeReasonsEditor`, `useCampaignSave`, `usePipelineSave`, `useRulesSave`, `useSequenceSave`, `useTemplateSave`), placeholders | `/settings` |

A screen picks the level it needs. Install once with `app.use(createCrm({ url, anonKey, storage: localStorage, workspaceMemory: browserWorkspaceMemory() }))`. Sign-in, the workspace header and realtime refresh are then handled for you. The remembered workspace is kept per user (`crm.workspace:<userId>`) and forgotten on sign-out.

## Rules for new code

- Read through `useView` / `usePagedView` / `useRow`, write through `useAction` (or `ActionButton`). They keep lists fresh after every action and every realtime event.
- A read the views cannot express: `useCrmQuery({ key, fn, invalidatedBy })`. `fn` gets `{ client, workspaceId }` and should call `fetchView`, `fetchRow` or `callRpc` from `@crm/core`; the query is scoped to the user and workspace, retried once on an expired token, its errors are `CrmError`s, and it refreshes whenever one of the `invalidatedBy` views refreshes. `useCrm().client.supabase` (already signed in and scoped) is the last resort, inside such an `fn`.
- Never create your own Supabase client and never copy backend data into a store. Keep your own UI state in a store as you like.
- Filters are typed per view: `{ column, op, value }` with the view's columns or `column->>key` JSON paths. Use `anyOf: [filter, ...]` for an OR group; core encodes and escapes it.
- `useAction` has `run(args)` (rejects on failure; use it when you await and branch) and `trigger(args)` (resolves to the result or `null`, never throws; use it in templates and fire-and-forget handlers). Both keep `error`.
- Show errors with `ActionError`: it shows `userMessage` and only the details documented for users. `CrmError.debugMessage` holds the raw server text and is never shown. Worker and crawl errors go through `jobErrorText`.
- Reads of up to 1000 rows in one go use `useCappedView`, which exposes `total` and `truncated`; show `TruncatedNotice` when it is cut.
- Labels and sentences belong in `@crm/ui`; `@crm/vue` returns codes and keys.
- A new backend RPC: run `npm run gen`, then add it to `RPC_CATALOG` in `packages/core/src/catalog.ts` (who may call it, which views it refreshes). Type check and tests fail until you do.
- User-facing error text lives in `packages/core/src/errors.ts`.

## Commands

Run from this folder. The local stack must be running (`npx supabase start` in `v2/`).

| Command | Does |
|---|---|
| `npm install` | Install (`.npmrc` sets `ignore-scripts=true`) |
| `npm run gen` | Regenerate the view and RPC lists from `../types/api_v1.ts` |
| `npm test` | Generated-file check, type check, unit, component and integration tests |
| `npm run test:unit` | Unit and component tests only (no stack needed) |
| `npm run dev` | Playground at http://localhost:5180 (writes `playground/.env.local` from the local stack) |
| `npm run dev:app` | The app (`app/`, Phase 3 screens) at http://localhost:5181 (writes `app/.env.local`) |

Demo data for the playground: `SEED_EMAIL=<login> SEED_PASSWORD=<password> node playground/scripts/seed.mjs` (after `npm run dev` once; the workspace needs the hu-webshop pack) creates a campaign with leads in several stages, its outcome reasons, a sender, a template, drafts, a note and a deal.

Demo batch for the app: `npm run seed:app` (local stack running; `DEMO_EMAIL` and `DEMO_PASSWORD` of the Demo workspace owner in `app/.env.demo.local`). Each run creates a new "Demo batch <date time>" campaign with the pack's triage rules and 80 fake webshops, then acts as a worker on that run's jobs only (crawls, registry, some AI answers; nothing external is called), so leads land in New, Strong, Needs check and Dead with crawl failures and still-queued crawls. The first run creates a worker login and stores it in the same file.

Integration tests create their own logins and workspaces and delete them afterwards. To sign in to the playground, create a login with `scripts/create-workspace.sh <email> "<name>" hu-webshop` in `v2/`.
